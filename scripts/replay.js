#!/usr/bin/env node
/**
 * replay.js
 *
 * Replays a finished /dev-flow task's recon against two versions of a skill, in
 * interactive sessions you watch (one Herdr tab per version), and scores the
 * result against what actually shipped.
 *
 * The private repository stays where it is. Each replay is a throwaway clone of
 * it, cut back to the commit the task started from: every ref, the remote and
 * the reflog are removed and unreachable objects pruned, so nothing the task
 * went on to build can be read from the clone. The skill version under test is
 * installed as a project skill in that clone. Case data and scores go to a
 * results directory you name (keep it git-ignored in the private repo); nothing
 * from the private repository is written into this one.
 *
 * Usage:
 *   node scripts/replay.js candidates --repo <path>
 *   node scripts/replay.js prepare --repo <path> --task <KEY> --skill plan-brief \
 *        --ref <git-ref|WORKING> --results <dir> [--clones <dir>]
 *   node scripts/replay.js score --results <dir> --task <KEY> --ref <git-ref|WORKING> [--repo <path>]
 *
 * `candidates` lists the tasks that can be replayed (a brief, an approved plan,
 * an acceptance-test base still in the history and a shipped commit on the main
 * line), with how many source files shipped. `prepare` makes the cut clone and
 * prints the prompt for the tab. Clones go beside the repository by default
 * (<repo>/../.replay-clones), so the same ancestor CLAUDE.md files load as in a
 * real session there. `score` reads the brief and the
 * session transcript once the tab is done; run again after the clone is gone,
 * it re-scores the saved brief.
 */

'use strict';

const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MAIN_REF = 'origin/main';

// ─── git ─────────────────────────────────────────────────────────────────────

function git(cwd, args, opts = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}

function gitOk(cwd, args) {
  try { git(cwd, args); return true; } catch { return false; }
}

// ─── Task discovery ──────────────────────────────────────────────────────────

const KEY_RE = /^[A-Z][A-Z0-9]+-[0-9]+$/;

// The acceptance-test base, as ACCEPTANCE_TESTS.md records it: the first sha
// under "## Base commit", else the first backticked sha in the file.
function readBase(manifest) {
  const section = manifest.match(/^## Base commit\s*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m);
  const inSection = section && section[1].match(/\b[0-9a-f]{7,40}\b/);
  if (inSection) return inSection[0];
  const ticked = manifest.match(/`([0-9a-f]{7,40})`/);
  return ticked ? ticked[1] : null;
}

// Commits on the main line's first-parent history that shipped the task: a
// squash commit whose subject starts with the key, or a merge of a branch
// named for it. Each one's own change is its diff against its first parent.
function shippedCommits(repo, key, start) {
  const log = git(repo, ['log', '--first-parent', '--format=%H%x09%s', `${start}..${MAIN_REF}`]);
  const branchRe = new RegExp(`/${key}-`);
  return log.split('\n').filter(Boolean).map(l => l.split('\t'))
    .filter(([, subject]) => subject.startsWith(`${key}:`) || subject.startsWith(`${key} `) || branchRe.test(subject))
    .map(([sha]) => sha);
}

// Test files, lockfiles and snapshots aren't what recon is asked to find: the
// acceptance tests are written after the brief, and lockfiles follow installs.
function isSourceFile(f) {
  return !/(^|\/)(__tests__|tests?|e2e|__snapshots__)\//.test(f)
    && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(f)
    && !/(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(f)
    && !f.startsWith('.dev-flow/');
}

// The answer key is the shipped source files that already existed when the
// task started (modified or deleted). Naming those is recon's job; where a new
// file goes is the plan's, and a brief can't name its exact path in advance.
function shippedFiles(repo, commits, start) {
  const existing = new Set(git(repo, ['ls-tree', '-r', '--name-only', start]).split('\n'));
  const files = new Set();
  for (const sha of commits) {
    const out = git(repo, ['diff', '--name-only', '--no-renames', `${sha}^1`, sha]);
    for (const f of out.split('\n').filter(Boolean)) if (isSourceFile(f) && existing.has(f)) files.add(f);
  }
  return [...files].sort();
}

// How a bare filename in a brief can be resolved. A name that occurs once in
// the tree at the start is unambiguous. A name shared across top-level
// packages (workers/wrangler.toml, pages-admin/wrangler.toml) is resolvable
// when each package holds one copy: the brief has to say which package.
function basenameIndex(repo, start) {
  const byName = new Map();
  for (const f of git(repo, ['ls-tree', '-r', '--name-only', start]).split('\n').filter(Boolean)) {
    const b = path.posix.basename(f);
    if (!byName.has(b)) byName.set(b, []);
    byName.get(b).push(f);
  }
  return byName;
}

function resolvableNames(files, byName) {
  const uniqueNames = [];
  const sharedNames = {};
  for (const f of files) {
    const b = path.posix.basename(f);
    const all = byName.get(b) || [];
    if (all.length === 1) { uniqueNames.push(b); continue; }
    const pkgs = all.map(p => p.split('/')[0]);
    if (f.includes('/') && pkgs.filter(p => p === f.split('/')[0]).length === 1) sharedNames[b] = [...new Set(pkgs)];
  }
  return { uniqueNames, sharedNames };
}

function resolveTask(repo, key) {
  const dir = path.join(repo, '.dev-flow', key);
  const need = ['PLAN_BRIEF.md', 'PLAN.md', 'ACCEPTANCE_TESTS.md'];
  for (const f of need) if (!fs.existsSync(path.join(dir, f))) return { key, skip: `no ${f}` };
  if (fs.existsSync(path.join(dir, 'BUG_CONTEXT.md'))) return { key, skip: 'bug path' };

  const base = readBase(fs.readFileSync(path.join(dir, 'ACCEPTANCE_TESTS.md'), 'utf8'));
  if (!base) return { key, skip: 'no base recorded' };
  if (!gitOk(repo, ['cat-file', '-e', `${base}^{commit}`])) return { key, skip: `base ${base} not in history` };

  let since;
  try { since = git(repo, ['merge-base', base, MAIN_REF]); } catch { return { key, skip: 'no merge-base' }; }
  const commits = shippedCommits(repo, key, since);
  if (!commits.length) return { key, skip: 'nothing shipped on the main line' };

  // Where the task's branch left the main line, which is the tree recon read.
  // A squash-merged branch isn't in main's history, so its merge-base with
  // main is that point. A merged branch is, so the merge-base would be the
  // base itself: take the fork point of the earliest shipping merge instead.
  const first = commits[commits.length - 1];
  const parents = git(repo, ['rev-list', '--parents', '-n', '1', first]).split(' ').slice(1);
  const start = parents.length > 1 ? git(repo, ['merge-base', parents[0], parents[1]]) : since;

  return {
    key, base, start, shipped: commits,
    files: shippedFiles(repo, commits, start),
    names: basenameIndex(repo, start),
    ticketContext: fs.existsSync(path.join(dir, 'TICKET_CONTEXT.md')),
    briefDate: fs.statSync(path.join(dir, 'PLAN_BRIEF.md')).mtime.toISOString().slice(0, 10),
  };
}

// ─── Commands ────────────────────────────────────────────────────────────────

function candidates({ repo }) {
  const root = path.join(repo, '.dev-flow');
  const rows = fs.readdirSync(root).filter(k => KEY_RE.test(k)).sort().map(k => resolveTask(repo, k));
  for (const r of rows) {
    if (r.skip) { console.log(`${r.key.padEnd(12)} skip: ${r.skip}`); continue; }
    console.log(`${r.key.padEnd(12)} ${String(r.files.length).padStart(3)} source file(s) · ${r.shipped.length} shipped commit(s) · ticket context ${r.ticketContext ? 'yes' : 'no'} · brief ${r.briefDate}`);
  }
}

function readSkill(skill, ref) {
  if (ref === 'WORKING') return fs.readFileSync(path.join(ROOT, 'skills', skill, 'SKILL.md'), 'utf8');
  return execFileSync('git', ['show', `${ref}:skills/${skill}/SKILL.md`],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// Cut the history at the start commit: no ref, remote or reflog may reach
// anything the task built afterwards, and the check fails closed.
function cutClone(repo, clone, t) {
  git(os.tmpdir(), ['clone', '--quiet', '--no-local', '--no-checkout', repo, clone]);
  git(clone, ['checkout', '--quiet', '--detach', t.start]);
  for (const ref of git(clone, ['for-each-ref', '--format=%(refname)']).split('\n').filter(Boolean)) {
    git(clone, ['update-ref', '-d', ref]);
  }
  git(clone, ['remote', 'remove', 'origin']);
  git(clone, ['checkout', '--quiet', '-b', 'replay']);
  git(clone, ['reflog', 'expire', '--expire=now', '--all']);
  git(clone, ['gc', '--quiet', '--prune=now']);
  for (const sha of [t.base, ...t.shipped]) {
    if (gitOk(clone, ['cat-file', '-e', `${sha}^{commit}`])) throw new Error(`cut failed: ${sha} is still reachable`);
  }
}

function label(ref) { return ref === 'WORKING' ? 'working' : ref.replace(/[^A-Za-z0-9._-]/g, '-'); }

function prepare({ repo, task, skill, ref, results, clones }) {
  const t = resolveTask(repo, task);
  if (t.skip) throw new Error(`${task} can't be replayed: ${t.skip}`);
  const skillText = readSkill(skill, ref);

  const parent = clones || path.join(path.dirname(repo), '.replay-clones');
  fs.mkdirSync(parent, { recursive: true });
  const clone = fs.mkdtempSync(path.join(parent, `${task}-${label(ref)}-`));
  try {
    cutClone(repo, clone, t);
  } catch (err) {
    fs.rmSync(clone, { recursive: true, force: true });
    throw err;
  }

  const skillDir = path.join(clone, '.claude', 'skills', skill);
  if (fs.existsSync(skillDir)) throw new Error(`the repo already has a project skill named ${skill}`);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillText);

  if (t.ticketContext) {
    fs.mkdirSync(path.join(clone, '.dev-flow', task), { recursive: true });
    fs.copyFileSync(path.join(repo, '.dev-flow', task, 'TICKET_CONTEXT.md'),
                    path.join(clone, '.dev-flow', task, 'TICKET_CONTEXT.md'));
  }

  fs.mkdirSync(results, { recursive: true });
  const record = {
    task, skill, ref, clone, start: t.start, base: t.base, shipped: t.shipped, files: t.files,
    ...resolvableNames(t.files, t.names),
    planPath: path.join(repo, '.dev-flow', task, 'PLAN.md'),
    preparedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(results, `${task}.${label(ref)}.json`), JSON.stringify(record, null, 2));

  // Without a ticket context the original run started from a typed task; the
  // nearest record of it is the original brief's Goal line.
  const goal = section(fs.readFileSync(path.join(repo, '.dev-flow', task, 'PLAN_BRIEF.md'), 'utf8'), 'Goal').trim();
  const context = t.ticketContext
    ? ` The ticket context is at \`.dev-flow/${task}/TICKET_CONTEXT.md\`.`
    : ` There's no ticket context. The task: ${goal.replace(/\s+/g, ' ')}`;
  console.log(JSON.stringify({
    clone,
    prompt: `/${skill} ${task}.${context} Write the brief to \`.dev-flow/${task}/PLAN_BRIEF.md\`, then stop — don't enter plan mode.`,
  }, null, 2));
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bareName = base => new RegExp(`(^|[^A-Za-z0-9_.-])${escapeRe(base)}($|[^A-Za-z0-9_-])`);
const packageName = pkg => new RegExp(`(^|[^A-Za-z0-9_-])${escapeRe(pkg)}(/|[^A-Za-z0-9_-]|$)`);
const PATH_RE = /[\w.@()\[\]+-]*\/[\w.@()\[\]+\/-]*\.\w+/g;

// The packages a line points at: named outright, or through a package-relative
// path (`src/types/environment.ts`) that exists in only one of them.
function packagesOnLine(line, pkgs, tree) {
  const hit = new Set(pkgs.filter(p => packageName(p).test(line)));
  for (const token of line.match(PATH_RE) || []) {
    const t = token.replace(/^\.\//, '');
    const owners = new Set(tree.filter(f => f === t || f.endsWith(`/${t}`)).map(f => f.split('/')[0]));
    if (owners.size === 1) {
      const [owner] = owners;
      if (pkgs.includes(owner)) hit.add(owner);
    }
  }
  return [...hit];
}

// A shipped file counts as found when the text names its last two path
// segments ("stores/config.js"), which survives the abbreviated prefixes briefs
// use, or its bare filename where that name is unique in the tree. A bare name
// shared across packages counts when the brief ties it to this file's package:
// on the same line, else the nearest line above it in the same section that
// points at one of the packages holding that name.
function mentions(text, file, { uniqueNames, sharedNames = {}, tree = [] }) {
  const parts = file.split('/');
  const tail = parts.slice(-2).join('/');
  if (text.includes(tail)) return true;
  const base = parts[parts.length - 1];
  if (uniqueNames.includes(base)) return bareName(base).test(text);
  const pkgs = sharedNames[base];
  if (!pkgs) return false;
  let last = null;
  for (const line of text.split('\n')) {
    if (/^##\s/.test(line)) last = null;
    const onLine = packagesOnLine(line, pkgs, tree);
    if (bareName(base).test(line) && (onLine.length ? onLine : [last]).includes(parts[0])) return true;
    if (onLine.length) last = onLine[onLine.length - 1];
  }
  return false;
}

function section(text, heading) {
  const m = text.match(new RegExp(`^##\\s+${heading}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'mi'));
  return m ? m[1] : '';
}

// Recall alone rewards listing everything, so report how many distinct paths
// the text names alongside it.
function recall(files, text, names) {
  const hit = files.filter(f => mentions(text, f, names));
  const named = new Set(text.match(PATH_RE) || []).size;
  return { found: hit.length, of: files.length, pathsNamed: named, missed: files.filter(f => !hit.includes(f)) };
}

function realpathOr(p) {
  try { return fs.realpathSync(p); } catch { return path.resolve(p); }
}

function transcriptMetrics(clone, skill) {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const dir = path.join(configDir, 'projects', fs.realpathSync(clone).replace(/[^A-Za-z0-9]/g, '-'));
  if (!fs.existsSync(dir)) return { error: `no transcript under ${dir}` };
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))
    .map(f => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!files.length) return { error: `no transcript under ${dir}` };

  const raw = fs.readFileSync(files[0], 'utf8');
  const events = raw.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const main = events.filter(e => !e.isSidechain);
  const stamps = main.filter(e => e.type === 'user' || e.type === 'assistant').map(e => Date.parse(e.timestamp)).filter(Number.isFinite);
  let turns = 0, subagents = 0;
  for (const e of main) {
    if (e.type !== 'assistant') continue;
    turns++;
    for (const b of e.message?.content || []) {
      if (b.type === 'tool_use' && (b.name === 'Agent' || b.name === 'Task')) subagents++;
    }
  }
  // Which copy of the skill ran: the harness names its base directory on load.
  const loaded = [...raw.matchAll(/Base directory for this skill: ([^"\\]+)/g)].map(m => m[1].trim());
  const expected = path.join(fs.realpathSync(clone), '.claude', 'skills', skill);
  return {
    transcript: files[0],
    wallSeconds: stamps.length > 1 ? Math.round((Math.max(...stamps) - Math.min(...stamps)) / 1000) : null,
    assistantMessages: turns,
    subagents,
    skillLoadedFrom: loaded,
    skillUnderTest: loaded.some(p => realpathOr(p) === realpathOr(expected)),
  };
}

// Once the clone is removed, score re-reads the brief saved beside the record
// and keeps the session figures from the last score; it then needs --repo to
// read the tree the task started from.
function score({ results, task, ref, repo }) {
  const stem = path.join(results, `${task}.${label(ref)}`);
  const record = JSON.parse(fs.readFileSync(`${stem}.json`, 'utf8'));
  const cloneBrief = path.join(record.clone, '.dev-flow', task, 'PLAN_BRIEF.md');
  const live = fs.existsSync(cloneBrief);
  const briefPath = live ? cloneBrief : `${stem}.PLAN_BRIEF.md`;
  if (!fs.existsSync(briefPath)) throw new Error(`no brief at ${cloneBrief} or ${briefPath}`);
  const brief = fs.readFileSync(briefPath, 'utf8');

  // The tree at the start, to resolve package-relative paths: from the clone
  // while it exists, else from the repository.
  const treeRepo = live ? record.clone : repo;
  if (!treeRepo) throw new Error(`the clone is gone: pass --repo to read the tree at ${record.start}`);
  const tree = git(treeRepo, ['ls-tree', '-r', '--name-only', record.start]).split('\n').filter(Boolean);
  const names = record.sharedNames
    ? { uniqueNames: record.uniqueNames, sharedNames: record.sharedNames, tree }
    : { ...resolvableNames(record.files, basenameIndex(treeRepo, record.start)), tree };
  let session;
  if (live) session = transcriptMetrics(record.clone, record.skill);
  else if (fs.existsSync(`${stem}.score.json`)) session = JSON.parse(fs.readFileSync(`${stem}.score.json`, 'utf8')).session;
  else session = { error: 'clone removed and no earlier score' };

  const out = {
    task, ref,
    filesToModify: recall(record.files, section(brief, 'Files to Modify'), names),
    anywhereInBrief: recall(record.files, brief, names),
    session,
  };
  if (live) fs.copyFileSync(briefPath, `${stem}.PLAN_BRIEF.md`);
  fs.writeFileSync(`${stem}.score.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function arg(args, name) {
  const i = args.indexOf(`--${name}`);
  return i !== -1 ? args[i + 1] : undefined;
}

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const opts = {
    repo: arg(args, 'repo') && path.resolve(arg(args, 'repo')),
    task: arg(args, 'task'),
    skill: arg(args, 'skill'),
    ref: arg(args, 'ref'),
    results: arg(args, 'results') && path.resolve(arg(args, 'results')),
    clones: arg(args, 'clones') && path.resolve(arg(args, 'clones')),
  };
  if (opts.task && !KEY_RE.test(opts.task)) throw new Error(`invalid --task: ${opts.task}`);
  if (opts.skill && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(opts.skill)) throw new Error(`invalid --skill: ${opts.skill}`);
  if (opts.ref && opts.ref !== 'WORKING' && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(opts.ref)) throw new Error(`invalid --ref: ${opts.ref}`);

  const required = { candidates: ['repo'], prepare: ['repo', 'task', 'skill', 'ref', 'results'], score: ['results', 'task', 'ref'] }[cmd];
  if (!required) {
    console.error('usage: node scripts/replay.js candidates|prepare|score [options] — see the header of this file');
    process.exit(1);
  }
  for (const k of required) if (!opts[k]) throw new Error(`${cmd} needs --${k}`);
  ({ candidates, prepare, score })[cmd](opts);
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
}
