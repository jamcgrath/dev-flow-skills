#!/usr/bin/env node
/**
 * guard.js — dev-flow's PreToolUse guard hook.
 *
 * On the branch of a dev-flow task (a `.dev-flow/<task>/` whose name the branch
 * carries), it blocks with exit 2:
 *   - Edit / Write / MultiEdit / NotebookEdit to a protected acceptance test once
 *     `BUILD_STARTED` exists, unless an approved amendment names the path;
 *   - `git push` and `gh pr create` while `PLAN.md` exists and `REVIEW_APPROVED`
 *     doesn't.
 * Anywhere else, and on any error of its own, it exits 0: a broken guard must
 * never block unrelated work. Shell writes to a test (`sed -i`, `cp`) are out
 * of its reach; verify-build's tamper check covers those.
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

/** The task dir the branch belongs to: `<prefix>/<task>` or `<prefix>/<task>-<slug>`, longest name wins. */
function findTask(root, branch) {
  const tail = branch.slice(branch.lastIndexOf('/') + 1);
  const names = fs.readdirSync(path.join(root, '.dev-flow'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((n) => tail === n || tail.startsWith(`${n}-`))
    .sort((a, b) => b.length - a.length);
  return names[0] || null;
}

/** Each `## <heading…>` section of a markdown file, as { heading, body }. */
function sections(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('## ')) out.push({ heading: line.slice(3), body: [] });
    else if (out.length) out[out.length - 1].body.push(line);
  }
  return out.map((s) => ({ heading: s.heading, body: s.body.join('\n') }));
}

const normalise = (p) => path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\.\//, '');

/** Protected paths from the manifest, minus any an approved amendment names. */
function protectedPaths(manifestText) {
  const secs = sections(manifestText);
  const listed = secs
    .filter((s) => s.heading.startsWith('Acceptance test files'))
    .flatMap((s) => s.body.split('\n'))
    .map((l) => l.match(/^\s*[-*]\s+`?([^\s`]+)`?/))
    .filter(Boolean)
    .map((m) => normalise(m[1]));
  const amended = secs.filter((s) => s.heading.startsWith('Approved test amendment')).map((s) => s.body).join('\n');
  return listed.filter((p) => !amended.includes(p));
}

/** On-disk realpath (true case on macOS) of the nearest existing ancestor, plus the missing tail. */
function realish(p) {
  let head = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(head)) {
    const parent = path.dirname(head);
    if (parent === head) break;
    tail.unshift(path.basename(head));
    head = parent;
  }
  return path.join(fs.realpathSync.native(head), ...tail);
}

/**
 * True when a shell command runs `git … push` or `gh … pr create` in any of its segments. Quotes and
 * backslashes are dropped first, so `"git" push` and `bash -c 'git push'` are caught too.
 */
function isPushOrPr(command) {
  for (const segment of command.replace(/["'`\\]/g, ' ').split(/&&|\|\||[;&|\n()]/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    const at = words.findIndex((w) => /^(?:git|gh)$/.test(path.basename(w)));
    if (at < 0) continue;
    const tool = path.basename(words[at]);
    const args = [];
    for (let i = at + 1; i < words.length; i++) {
      if (words[i].startsWith('-')) {
        if (tool === 'git' && /^-[Cc]$/.test(words[i])) i++;
        continue;
      }
      args.push(words[i]);
    }
    if (tool === 'git' && args[0] === 'push') return true;
    if (tool === 'gh' && args[0] === 'pr' && args[1] === 'create') return true;
  }
  return false;
}

/** The decision for one PreToolUse payload: null to allow, or the message to block with. */
function decide(input) {
  const cwd = input.cwd || process.cwd();
  const toolInput = input.tool_input || {};
  const isEdit = EDIT_TOOLS.has(input.tool_name);
  const isBash = input.tool_name === 'Bash' && isPushOrPr(String(toolInput.command || ''));
  if (!isEdit && !isBash) return null;

  const root = fs.realpathSync.native(git(cwd, ['rev-parse', '--show-toplevel']));
  if (!fs.existsSync(path.join(root, '.dev-flow'))) return null;
  const branch = git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const task = branch && findTask(root, branch);
  if (!task) return null;
  const taskDir = path.join(root, '.dev-flow', task);

  if (isBash) {
    if (!fs.existsSync(path.join(taskDir, 'PLAN.md'))) return null;
    if (fs.existsSync(path.join(taskDir, 'REVIEW_APPROVED'))) return null;
    return `dev-flow: task ${task} hasn't passed its REVIEW gate, so nothing is pushed and no PR is opened yet. ` +
      `Present the REVIEW gate (dev-flow step 10); the human's approval writes .dev-flow/${task}/REVIEW_APPROVED.`;
  }

  if (!fs.existsSync(path.join(taskDir, 'BUILD_STARTED'))) return null;
  const target = toolInput.file_path || toolInput.notebook_path;
  if (!target) return null;
  const rel = normalise(path.relative(root, realish(path.resolve(cwd, target))));
  if (rel.startsWith('../') || path.isAbsolute(rel)) return null;
  const manifest = fs.readFileSync(path.join(taskDir, 'ACCEPTANCE_TESTS.md'), 'utf8');
  if (!protectedPaths(manifest).includes(rel)) return null;
  return `dev-flow: ${rel} is a protected acceptance test for task ${task} (.dev-flow/${task}/ACCEPTANCE_TESTS.md). ` +
    'The build satisfies these tests and never edits them. If the test looks wrong, stop and ask the human for an amendment; ' +
    'once approved, record it under "## Approved test amendment (post-build)" with a Paths: line naming this file, then edit it.';
}

function main() {
  let message = null;
  try {
    message = decide(JSON.parse(fs.readFileSync(0, 'utf8')));
  } catch {
    process.exit(0);
  }
  if (!message) process.exit(0);
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

if (require.main === module) main();

module.exports = { decide, findTask, protectedPaths, isPushOrPr };
