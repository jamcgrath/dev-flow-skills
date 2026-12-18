'use strict';

// Unit tests for guard.js beyond the acceptance set: command parsing and path case.

const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const { execFileSync } = require('child_process');

const { decide, isPushOrPr } = require('./guard');

test('push and PR commands are found however they are written', () => {
  for (const c of [
    'git push',
    'git -C some/dir push origin HEAD',
    '"git" push',
    "bash -c 'git push --force'",
    'cd x && gh pr create --fill',
    '/usr/bin/git push',
    'gi"t" pu\\sh',
    "$'git' push",
    'gh -R owner/repo pr create',
    'gh --repo owner/repo pr create --fill',
    'git --git-dir .git push',
    'git -C "/path with space" push',
    'GIT_TRACE=1 sudo git push',
    'eval git push',
    'git \\\npush origin HEAD',
    'git -c alias.ship=push ship',
    'git commit -q -F - <<EOF\nsubject\nEOF\ngit push',
    "# it's approved\ngit push -u origin HEAD",
    'grep -q ok <<< "$out"\ngit push',
    'gh pr new --fill',
  ]) assert.equal(isPushOrPr(c), true, c);
});

test('other git and gh commands, and commands that only mention a push, are not push or PR', () => {
  for (const c of [
    'git commit -m "push the fix"',
    'git commit -m "wip; git push later"',
    'git log --oneline',
    'gh pr view 12',
    'gh pr list',
    'npm run push',
    'grep -rn "git push" .',
    'echo "gh pr create" > notes.md',
    'echo git push',
    'git commit -m x  # commit only (git push waits for the gate)',
    'git status # then; git push',
    "git commit -q -F - <<'EOF'\nSubject\n\nApproach: git push is blocked until the gate.\nEOF",
  ]) assert.equal(isPushOrPr(c), false, c);
});

test('an amendment frees only the exact paths it names', () => {
  const { protectedPaths } = require('./guard');
  const manifest = [
    '## Acceptance test files (protected — builder must satisfy, not edit)',
    '- tests/a.test.ts',
    '- tests/a.test.tsx',
    '- login.spec.ts',
    '- e2e/login.spec.ts',
    '',
    '## Approved test amendment (post-build)',
    'Paths: `tests/a.test.tsx`, e2e/login.spec.ts',
    '',
  ].join('\n');
  assert.deepEqual(protectedPaths(manifest), ['tests/a.test.ts', 'login.spec.ts']);
});

test('on a case-insensitive filesystem, a differently cased path to a protected test is still blocked', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-flow-guard-case-'));
  fs.writeFileSync(path.join(dir, 'probe'), '');
  if (!fs.existsSync(path.join(dir, 'PROBE'))) return t.skip('filesystem is case-sensitive');

  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir });
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  git('checkout', '-q', '-b', 'feature/case-task');
  fs.mkdirSync(path.join(dir, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests', 'acceptance', 'login.test.js'), '');
  const td = path.join(dir, '.dev-flow', 'case-task');
  fs.mkdirSync(td, { recursive: true });
  fs.writeFileSync(path.join(td, 'BUILD_STARTED'), '');
  fs.writeFileSync(path.join(td, 'ACCEPTANCE_TESTS.md'),
    '## Acceptance test files (protected — builder must satisfy, not edit)\n- tests/acceptance/login.test.js\n');

  const msg = decide({ cwd: dir, tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'Tests', 'Acceptance', 'LOGIN.test.js') } });
  assert.match(msg || '', /protected acceptance test/);
});
