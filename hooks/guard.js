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
  // Whole tokens only: amending tests/a.test.tsx must not free tests/a.test.ts.
  const amended = new Set(secs
    .filter((s) => s.heading.startsWith('Approved test amendment'))
    .flatMap((s) => s.body.split(/[\s,`'"()]+/))
    .filter(Boolean)
    .map(normalise));
  return listed.filter((p) => !amended.has(p));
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
 * A shell command split into simple commands, each a list of words, the way the shell reads it:
 * quotes join and unquote words, operators split only outside quotes, comments and heredoc bodies
 * are skipped.
 * Expansions (`$x`, `$(…)`) are left as text; the guard doesn't try to evaluate them.
 */
function simpleCommands(s) {
  const cmds = [[]];
  const heredocs = [];
  let word = null;
  const endWord = () => { if (word !== null) { cmds[cmds.length - 1].push(word); word = null; } };
  const endCmd = () => { endWord(); if (cmds[cmds.length - 1].length) cmds.push([]); };
  const quoted = (from, close) => {
    let j = from;
    let buf = '';
    while (j < s.length && s[j] !== close) {
      if (close === '"' && s[j] === '\\' && j + 1 < s.length) { buf += s[j + 1]; j += 2; } else buf += s[j++];
    }
    word = (word ?? '') + buf;
    return j + 1;
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '\n') i += 2; // line continuation joins the lines
    else if (c === '\\') { word = (word ?? '') + (s[i + 1] ?? ''); i += 2; }
    else if (c === "'") i = quoted(i + 1, "'");
    else if (c === '$' && s[i + 1] === "'") i = quoted(i + 2, "'");
    else if (c === '"') i = quoted(i + 1, '"');
    else if (c === '#' && word === null) { const nl = s.indexOf('\n', i); i = nl < 0 ? s.length : nl; } // comment
    else if (c === '<' && s[i + 1] === '<' && s[i + 2] === '<') { endWord(); i += 3; } // here-string: one word, no body
    else if (c === '<' && s[i + 1] === '<') {
      endWord();
      let j = i + 2;
      if (s[j] === '-') j++;
      while (s[j] === ' ' || s[j] === '\t') j++;
      let delim = '';
      while (j < s.length && !/[\s;&|()<>]/.test(s[j])) { if (!`'"\\`.includes(s[j])) delim += s[j]; j++; }
      heredocs.push(delim);
      i = j;
    } else if (c === '\n') {
      endCmd();
      i++;
      for (const delim of heredocs.splice(0)) {
        while (i < s.length) {
          const nl = s.indexOf('\n', i);
          const line = s.slice(i, nl < 0 ? s.length : nl);
          i = nl < 0 ? s.length : nl + 1;
          if (line.replace(/^\t+/, '') === delim) break;
        }
      }
    } else if (';&|()'.includes(c)) { endCmd(); i++; }
    else if (c === ' ' || c === '\t') { endWord(); i++; }
    else { word = (word ?? '') + c; i++; }
  }
  endCmd();
  return cmds.filter((w) => w.length);
}

const WRAPPERS = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'exec']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash']);
const VALUE_OPTIONS = {
  git: new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env']),
  gh: new Set(['-R', '--repo']),
};

/** The command's own words: leading VAR=value assignments and wrappers like sudo are dropped. */
function commandWords(words) {
  let k = 0;
  while (k < words.length && (/^[A-Za-z_]\w*=/.test(words[k]) || WRAPPERS.has(path.basename(words[k])))) k++;
  return words.slice(k);
}

/** True when a shell command runs `git … push` or `gh … pr create|new`, including inside `sh -c` and `eval`. */
function isPushOrPr(command) {
  for (const raw of simpleCommands(command)) {
    const words = commandWords(raw);
    if (!words.length) continue;
    const tool = path.basename(words[0]);
    if (SHELLS.has(tool)) {
      const at = words.indexOf('-c');
      if (at > 0 && at + 1 < words.length && isPushOrPr(words[at + 1])) return true;
      continue;
    }
    if (tool === 'eval') { if (isPushOrPr(words.slice(1).join(' '))) return true; continue; }
    if (tool !== 'git' && tool !== 'gh') continue;
    const args = [];
    const aliases = {};
    for (let i = 1; i < words.length; i++) {
      if (words[i].startsWith('-')) {
        if (VALUE_OPTIONS[tool].has(words[i])) {
          const alias = tool === 'git' && words[i] === '-c' && /^alias\.([^=]+)=(.*)$/.exec(words[i + 1] || '');
          if (alias) aliases[alias[1]] = alias[2].trim().split(/\s+/)[0];
          i++;
        }
        continue;
      }
      args.push(words[i]);
    }
    if (tool === 'git' && (args[0] === 'push' || aliases[args[0]] === 'push')) return true;
    if (tool === 'gh' && args[0] === 'pr' && (args[1] === 'create' || args[1] === 'new')) return true;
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
      `Present the REVIEW gate (dev-flow step 10); the human's approval writes .dev-flow/${task}/REVIEW_APPROVED. ` +
      'If this task passed its gate before the guard existed, ask the human whether to create that file.';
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
