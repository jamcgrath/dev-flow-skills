'use strict';

// Acceptance tests for the dev-flow guard hooks. They drive hooks/guard.js the
// way Claude Code does — PreToolUse JSON on stdin — inside a throwaway git repo,
// and assert only on its exit code and stderr.

const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT  = path.resolve(__dirname, '..');
const GUARD = path.join(ROOT, 'hooks', 'guard.js');

const PROTECTED_A = 'tests/acceptance/login.test.js';
const PROTECTED_B = 'tests/acceptance/other.test.js';

function manifest({ amendment = '' } = {}) {
  return [
    '## Base commit',
    'abc1234',
    '',
    '## Acceptance test files (protected — builder must satisfy, not edit)',
    `- ${PROTECTED_A}`,
    `- ${PROTECTED_B}            (sha256: 0f0f0f)`,
    '',
    amendment,
    '## Criterion → test',
    `- 1 → ${PROTECTED_A}`,
    '',
  ].join('\n');
}

const AMENDMENT_A = [
  '## Approved test amendment (post-build)',
  `Paths: \`${PROTECTED_A}\``,
  'Approved by the human at the needs-decision checkpoint on 2026-12-18.',
  'Changes ONLY: the expected redirect.',
  '',
].join('\n');

/**
 * A git repo on `branch` with one commit, and a .dev-flow/<task>/ per entry of
 * `tasks`: { name, plan, manifest, buildStarted, reviewApproved }.
 */
function repo({ branch = 'feature/guard-task-x', tasks = [], devFlow = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-flow-guard-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'README'), 'x\n');
  git('add', 'README');
  git('commit', '-q', '-m', 'init');
  git('checkout', '-q', '-b', branch);
  if (devFlow) fs.mkdirSync(path.join(dir, '.dev-flow'), { recursive: true });
  for (const t of tasks) {
    const td = path.join(dir, '.dev-flow', t.name);
    fs.mkdirSync(td, { recursive: true });
    if (t.plan !== false) fs.writeFileSync(path.join(td, 'PLAN.md'), '# plan\n');
    if (t.manifest !== undefined) fs.writeFileSync(path.join(td, 'ACCEPTANCE_TESTS.md'), t.manifest);
    if (t.buildStarted) fs.writeFileSync(path.join(td, 'BUILD_STARTED'), '');
    if (t.reviewApproved) fs.writeFileSync(path.join(td, 'REVIEW_APPROVED'), '');
  }
  return dir;
}

function run(input) {
  const raw = typeof input === 'string' ? input : JSON.stringify(input);
  return spawnSync('node', [GUARD], { input: raw, encoding: 'utf8', cwd: os.tmpdir() });
}

function edit(dir, rel, tool = 'Edit') {
  const abs = path.join(dir, rel);
  const tool_input = tool === 'NotebookEdit'
    ? { notebook_path: abs, new_source: 'x' }
    : tool === 'Write'
      ? { file_path: abs, content: 'x' }
      : tool === 'MultiEdit'
        ? { file_path: abs, edits: [{ old_string: 'a', new_string: 'b' }] }
        : { file_path: abs, old_string: 'a', new_string: 'b' };
  return run({ hook_event_name: 'PreToolUse', cwd: dir, tool_name: tool, tool_input });
}

function bash(dir, command) {
  return run({ hook_event_name: 'PreToolUse', cwd: dir, tool_name: 'Bash', tool_input: { command } });
}

const building = (extra = {}) => ({ name: 'guard-task', manifest: manifest(), buildStarted: true, ...extra });

// ─── 1. No .dev-flow/ → no-op ────────────────────────────────────────────────

test('1: in a repo with no .dev-flow/, edits and pushes pass', () => {
  const dir = repo({ devFlow: false });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(bash(dir, 'git push origin HEAD').status, 0);
  assert.equal(bash(dir, 'gh pr create --fill').status, 0);
});

// ─── 2. No matching task → no-op ─────────────────────────────────────────────

test('2: on a branch with no matching task dir, edits and pushes pass', () => {
  const dir = repo({ branch: 'feature/something-else', tasks: [building()] });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(bash(dir, 'git push origin HEAD').status, 0);
});

// ─── 3. Protected test edit during the build → blocked ───────────────────────

for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) {
  test(`3: ${tool} to a protected test once the build has started is blocked with exit 2`, () => {
    const dir = repo({ tasks: [building()] });
    const r = edit(dir, PROTECTED_A, tool);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /tests\/acceptance\/login\.test\.js/);
    assert.match(r.stderr, /guard-task/);
    assert.match(r.stderr, /amendment/i);
  });
}

test('3: a protected path listed with a trailing hash note is still protected', () => {
  const dir = repo({ tasks: [building()] });
  assert.equal(edit(dir, PROTECTED_B).status, 2);
});

// ─── 4. Before BUILD_STARTED → allowed ───────────────────────────────────────

test('4: editing a protected test before BUILD_STARTED exists passes', () => {
  const dir = repo({ tasks: [building({ buildStarted: false })] });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(edit(dir, PROTECTED_A, 'Write').status, 0);
});

// ─── 5. Approved amendment → that path allowed, others still blocked ─────────

test('5: a path named in an approved amendment passes; other protected paths stay blocked', () => {
  const dir = repo({ tasks: [building({ manifest: manifest({ amendment: AMENDMENT_A }) })] });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(edit(dir, PROTECTED_B).status, 2);
});

// ─── 6. Non-protected file during the build → allowed ────────────────────────

test('6: editing a non-protected file during the build passes', () => {
  const dir = repo({ tasks: [building()] });
  assert.equal(edit(dir, 'src/login.js').status, 0);
  assert.equal(edit(dir, 'tests/acceptance/login.test.js.bak', 'Write').status, 0);
});

// ─── 7. Push / PR before the REVIEW gate → blocked ───────────────────────────

test('7: git push before REVIEW_APPROVED is blocked with exit 2 and points at the REVIEW gate', () => {
  const dir = repo({ tasks: [building()] });
  const r = bash(dir, 'git push -u origin HEAD');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /REVIEW gate/);
});

test('7: gh pr create before REVIEW_APPROVED is blocked', () => {
  const dir = repo({ tasks: [building()] });
  assert.equal(bash(dir, 'gh pr create --title t --body b').status, 2);
});

test('7: a push inside a compound command is blocked', () => {
  const dir = repo({ tasks: [building()] });
  assert.equal(bash(dir, 'git add -A && git commit -m wip && git push').status, 2);
});

test('7: the push guard applies once PLAN.md exists, even before the build starts', () => {
  const dir = repo({ tasks: [{ name: 'guard-task' }] });
  assert.equal(bash(dir, 'git push').status, 2);
});

test('7: with REVIEW_APPROVED, push and PR pass', () => {
  const dir = repo({ tasks: [building({ reviewApproved: true })] });
  assert.equal(bash(dir, 'git push -u origin HEAD').status, 0);
  assert.equal(bash(dir, 'gh pr create --fill').status, 0);
});

test('7: other Bash commands pass before the gate', () => {
  const dir = repo({ tasks: [building()] });
  for (const c of ['git status', 'git commit -m "x"', 'gh pr view', 'node --test']) {
    assert.equal(bash(dir, c).status, 0, c);
  }
});

// ─── 8. Task ↔ branch matching ───────────────────────────────────────────────

test('8: branch <prefix>/<task> and <prefix>/<task>-<slug> both match', () => {
  for (const branch of ['feature/PROJ-1234', 'fix/PROJ-1234-short-slug']) {
    const dir = repo({ branch, tasks: [building({ name: 'PROJ-1234' })] });
    assert.equal(edit(dir, PROTECTED_A).status, 2, branch);
  }
});

test('8: task PROJ-123 does not match branch feature/PROJ-1234-x', () => {
  const dir = repo({ branch: 'feature/PROJ-1234-x', tasks: [building({ name: 'PROJ-123' })] });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(bash(dir, 'git push').status, 0);
});

test('8: when two task dirs match, the longest name wins', () => {
  const dir = repo({
    branch: 'feature/guard-hooks-x',
    tasks: [
      { name: 'guard', manifest: manifest(), buildStarted: false },
      { name: 'guard-hooks', manifest: manifest(), buildStarted: true },
    ],
  });
  assert.equal(edit(dir, PROTECTED_A).status, 2);
});

test('8: when two task dirs match, the shorter one building does not guard the longer one', () => {
  const dir = repo({
    branch: 'feature/guard-hooks-x',
    tasks: [
      { name: 'guard', manifest: manifest(), buildStarted: true },
      { name: 'guard-hooks', manifest: manifest(), buildStarted: false },
    ],
  });
  assert.equal(edit(dir, PROTECTED_A).status, 0);
});

// ─── 9. Fail open ────────────────────────────────────────────────────────────

test('9: malformed stdin exits 0', () => {
  assert.equal(run('not json {').status, 0);
  assert.equal(run('').status, 0);
});

test('9: a cwd that is not a git repo exits 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-flow-guard-nogit-'));
  fs.mkdirSync(path.join(dir, '.dev-flow', 'guard-task'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.dev-flow', 'guard-task', 'BUILD_STARTED'), '');
  assert.equal(edit(dir, PROTECTED_A).status, 0);
  assert.equal(bash(dir, 'git push').status, 0);
});

test('9: an unreadable manifest exits 0 for edits', () => {
  const dir = repo({ tasks: [{ name: 'guard-task', buildStarted: true }] });
  fs.mkdirSync(path.join(dir, '.dev-flow', 'guard-task', 'ACCEPTANCE_TESTS.md'));
  assert.equal(edit(dir, PROTECTED_A).status, 0);
});

// ─── 10. hooks.json registration ─────────────────────────────────────────────

test('10: hooks/hooks.json parses and registers the guard on PreToolUse for edits and Bash', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const entries = cfg.hooks && cfg.hooks.PreToolUse;
  assert.ok(Array.isArray(entries) && entries.length > 0, 'PreToolUse entries');

  const commandsFor = (tool) => entries
    .filter((e) => new RegExp(`^(?:${e.matcher})$`).test(tool))
    .flatMap((e) => e.hooks.map((h) => h.command));

  for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash']) {
    const cmds = commandsFor(tool);
    assert.ok(cmds.some((c) => c.includes('${CLAUDE_PLUGIN_ROOT}') && c.includes('hooks/guard.js')), tool);
  }
});

// ─── 11. Skill text ──────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('11: dev-flow step 7 writes BUILD_STARTED', () => {
  const step7 = read('skills/dev-flow/SKILL.md').split(/\n7\. /)[1].split(/\n8\. /)[0];
  assert.match(step7, /BUILD_STARTED/);
});

test('11: the REVIEW gate layout writes REVIEW_APPROVED on approval', () => {
  assert.match(read('skills/dev-flow/review-gate.md'), /REVIEW_APPROVED/);
});

test('11: the amendment template records its paths before the test edit', () => {
  const body = read('skills/author-acceptance-tests/SKILL.md');
  const tmpl = body.split('## Approved test amendment (post-build)').at(-1).split('## Criterion')[0];
  assert.match(tmpl, /Paths:/);
  const skill = read('skills/dev-flow/SKILL.md');
  assert.match(skill, /before (?:editing|the test edit|you edit)/i);
});

test('11: validate-skills passes with MAX_BODY_LENGTH unchanged at 19800', () => {
  assert.match(read('scripts/lib/skill-lint.js'), /const MAX_BODY_LENGTH = 19800;/);
  const r = spawnSync('node', [path.join(ROOT, 'scripts', 'validate-skills.js')], { encoding: 'utf8', cwd: ROOT });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// ─── 12. CI ──────────────────────────────────────────────────────────────────

test('12: lint.yml runs the guard tests', () => {
  const yml = read('.github/workflows/lint.yml');
  assert.match(yml, /run:\s*node --test[^\n]*hooks\//);
});
