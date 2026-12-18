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
  ]) assert.equal(isPushOrPr(c), true, c);
});

test('other git and gh commands are not push or PR', () => {
  for (const c of [
    'git commit -m "push the fix"',
    'git log --oneline',
    'gh pr view 12',
    'gh pr list',
    'npm run push',
  ]) assert.equal(isPushOrPr(c), false, c);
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
