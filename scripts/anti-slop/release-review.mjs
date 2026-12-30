#!/usr/bin/env node
/**
 * release-review.mjs
 *
 * Opt-in release guard: a release tag whose change set needs review must have a
 * recorded, acceptable review verdict for the exact tagged tree. Deterministic
 * and offline: it never calls a model. `record-review.mjs` writes the record
 * after the code-reviewer subagent returns.
 *
 * Config: anti-slop.config.json "release" section:
 *   enabled (default false), tagPattern ("v*"), requireVerdict ("accept"),
 *   recordDir (".anti-slop/reviews"), baseRef ("origin/master").
 *
 * The record is keyed by base commit + git tree hash, so a fix after review
 * invalidates it; review the fixed tree and record again. A missing record is
 * a blocked release, not a pass.
 *
 * Usage:
 *   node release-review.mjs [--tag <tag>] [--commit <rev>] [--base <ref>] [--json]
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { gateArgs, matchesAnyGlob } from './cli.mjs';
import { loadConfig } from './config.mjs';
import { changedFiles, reviewDecision } from './review-scope.mjs';

/** Default directory holding untracked review records. */
export const DEFAULT_RECORD_DIR = '.anti-slop/reviews';

/** Run git in the current repo and return trimmed output plus a readable failure. */
function git(args, { cwd = process.cwd(), env = process.env } = {}) {
  const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  return {
    ok: r.status === 0 && !r.error,
    out: (r.stdout ?? '').trim(),
    error: r.error?.message || (r.stderr ?? '').trim() || `git ${args[0]} failed`,
  };
}

/** True when a tag name (with or without refs/tags/) matches the configured glob. */
export function tagMatches(tag, pattern = 'v*') {
  const name = String(tag).replace(/^refs\/tags\//, '');
  return matchesAnyGlob(name, [pattern]);
}

/** Resolve a release target rev to its commit and exact git tree hash. */
export function resolveTargetTree(rev = 'HEAD') {
  const commit = git(['rev-parse', '--verify', `${rev}^{commit}`]);
  if (!commit.ok || !commit.out) throw new Error(`cannot resolve release target '${rev}' to a commit`);
  const tree = git(['rev-parse', '--verify', `${commit.out}^{tree}`]);
  if (!tree.ok || !tree.out) throw new Error(`cannot resolve tree for commit ${commit.out}`);
  return { commit: commit.out, tree: tree.out };
}

/**
 * The merge-base of the configured release baseRef and the target commit. If
 * the base contains the target (merge-base equals target, e.g. a tag on
 * origin/master), fall back to the target's parent instead of returning an
 * empty diff — otherwise every tag on master would pass unreviewed. The
 * fallback is skipped when recording a dirty working tree: its future commit
 * is a child of HEAD, so the merge-base is HEAD, not HEAD~1.
 */
export function resolveReleaseBase(baseRef, commit, { fallbackToParent = true } = {}) {
  const merged = git(['merge-base', baseRef, commit]);
  if (!merged.ok || !merged.out) {
    throw new Error(
      `cannot compute merge-base of release.baseRef '${baseRef}' and ${commit.slice(0, 12)} (set release.baseRef or pass --base)`,
    );
  }
  if (merged.out !== commit || !fallbackToParent) return merged.out;
  const parent = git(['rev-parse', '--verify', `${commit}~1`]);
  return parent.ok && parent.out ? parent.out : merged.out;
}

/**
 * Git tree hash of the working tree, including uncommitted tracked changes and
 * untracked (non-ignored) files, without touching the real index. A clean tree
 * equals HEAD^{tree}; a commit of these changes keeps the same tree hash.
 * `excludePaths` (for example a non-ignored recordDir) are removed from the
 * temporary index so review records never enter the hash.
 */
export function workingTreeTree(cwd = process.cwd(), excludePaths = []) {
  const head = git(['rev-parse', '--verify', 'HEAD'], { cwd });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'anti-slop-index-'));
  const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
  try {
    const read = head.ok && head.out
      ? git(['read-tree', 'HEAD'], { cwd, env })
      : git(['read-tree', '--empty'], { cwd, env });
    if (!read.ok) throw new Error(read.error);
    const add = git(['add', '-A'], { cwd, env });
    if (!add.ok) throw new Error(add.error);
    for (const raw of excludePaths) {
      const rel = path.relative(cwd, path.resolve(cwd, raw)).split(path.sep).join('/');
      if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const removed = git(['rm', '--cached', '-r', '--ignore-unmatch', '--', rel], { cwd, env });
      if (!removed.ok) throw new Error(removed.error);
    }
    const tree = git(['write-tree'], { cwd, env });
    if (!tree.ok || !tree.out) throw new Error(tree.error);
    return tree.out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Validate one record against the configured verdict and must-fix counts. */
export function evaluateReviewRecord(record, requiredVerdict = 'accept') {
  if (!record || typeof record !== 'object') {
    return { acceptable: false, problems: ['record is missing or not an object'] };
  }
  const problems = [];
  if (record.verdict !== requiredVerdict) {
    problems.push(`verdict ${JSON.stringify(record.verdict ?? null)} (required ${JSON.stringify(requiredVerdict)})`);
  }
  if (record.mustFix !== 0) problems.push(`mustFix ${JSON.stringify(record.mustFix ?? null)} (must be 0)`);
  if (record.unresolved !== 0) {
    problems.push(`unresolved ${JSON.stringify(record.unresolved ?? null)} (must be 0)`);
  }
  return { acceptable: problems.length === 0, problems };
}

/** Every JSON record under `recordDir`; unreadable files are ignored. */
export function readReviewRecords(recordDir = DEFAULT_RECORD_DIR) {
  const dir = path.resolve(recordDir);
  if (!existsSync(dir)) return [];
  const records = [];
  for (const name of readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort()) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, name), 'utf8').replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) records.push(parsed);
    } catch {
      /* a malformed record is not a matching record */
    }
  }
  return records;
}

/** The latest record for this exact base commit and tree, or null. */
export function findReviewRecord(records, base, tree) {
  const matches = records.filter((record) => record?.base === base && record?.tree === tree);
  if (matches.length === 0) return null;
  return matches.sort((a, b) =>
    String(b.reviewedAt ?? '').localeCompare(String(a.reviewedAt ?? '')),
  )[0];
}

/** Pure release decision from the review scope, matching record and verdict rule. */
export function releaseReviewDecision({ scope, record, requiredVerdict = 'accept' }) {
  if (!scope?.needed) return { status: 'skip', ok: true, reasons: scope?.reasons ?? [] };
  if (!record) return { status: 'missing', ok: false, reasons: [] };
  const evaluated = evaluateReviewRecord(record, requiredVerdict);
  if (!evaluated.acceptable) return { status: 'rejected', ok: false, reasons: evaluated.problems };
  return { status: 'accepted', ok: true, reasons: [] };
}

/** Write one review record into `recordDir`; returns the absolute file path. */
export function writeReviewRecord(recordDir, record) {
  const dir = path.resolve(recordDir);
  mkdirSync(dir, { recursive: true });
  const safe = (value) => String(value).replace(/[^a-zA-Z0-9._-]/g, '_');
  const file = path.join(dir, `${safe(record.base)}-${safe(record.tree)}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return file;
}

const USAGE =
  'Usage: node release-review.mjs [--tag <tag>] [--commit <rev>] [--base <ref>] [--json]\n' +
  'Config: anti-slop.config.json "release" (enabled, tagPattern, requireVerdict,\n' +
  '        recordDir, baseRef). Blocks a tag whose review-scope change set needs a\n' +
  '        review without a matching record (verdict accept, mustFix 0, unresolved 0).\n' +
  '        Record a verdict with record-review.mjs after code-reviewer returns.';

function emitJson(payload) {
  console.log(JSON.stringify(payload));
  return payload.ok ? 0 : 1;
}

function describeTarget(args, target) {
  return args.tag ? `tag ${String(args.tag).replace(/^refs\/tags\//, '')}` : `commit ${target.commit.slice(0, 12)}`;
}

function printBlocked({ args, target, baseRef, base, scope, decision, recordDir, record }) {
  const label = describeTarget(args, target);
  console.error(`[x] release-review: blocked - ${label} (tree ${target.tree}) needs a review record.`);
  console.error(`    Scope from ${baseRef} (${base.slice(0, 12)}): ${scope.reasons.join('; ')}`);
  if (decision.status === 'missing') {
    console.error(`    No review record for base ${base} and tree ${target.tree} under ${recordDir}.`);
  } else {
    console.error('    The matching record is not acceptable:');
    for (const problem of decision.reasons) console.error(`      - ${problem}`);
  }
  if (record) console.error('    After fixing, review the new tree and record again:');
  else console.error(`    Run the review: /review ${base}`);
  console.error(
    '    Record the verdict: node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0',
  );
}

function main() {
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage: USAGE,
    spec: { '--tag': 'string', '--commit': 'string', '--base': 'string', '--json': 'flag' },
    defaults: {},
  });
  const config = loadConfig();
  const releaseCfg = config.release ?? {};
  const finish = (payload) => (args.json ? emitJson(payload) : null);

  if (releaseCfg.enabled !== true) {
    if (args.json) return finish({ status: 'disabled', ok: true });
    console.log('[release-review] disabled - set release.enabled true in anti-slop.config.json to guard tag pushes.');
    return 0;
  }
  const tagPattern = releaseCfg.tagPattern ?? 'v*';
  if (args.tag && !tagMatches(args.tag, tagPattern)) {
    if (args.json) return finish({ status: 'skip', ok: true, reason: 'tag does not match tagPattern', tag: args.tag });
    console.log(`[release-review] skip - tag ${args.tag} does not match release.tagPattern '${tagPattern}'.`);
    return 0;
  }
  if (config.review?.enabled === false) {
    if (args.json) return finish({ status: 'skip', ok: true, reason: 'review.enabled is false' });
    console.log('[release-review] skip - review.enabled is false (repo uses its own review protocol).');
    return 0;
  }

  let target;
  let base;
  try {
    target = resolveTargetTree(args.commit ?? args.tag ?? 'HEAD');
    const baseRef = args.base ?? releaseCfg.baseRef ?? 'origin/master';
    base = resolveReleaseBase(baseRef, target.commit);
    const diff = changedFiles(base, target.commit);
    const scope = reviewDecision(diff, config.review ?? {});
    const recordDir = releaseCfg.recordDir ?? DEFAULT_RECORD_DIR;
    const records = readReviewRecords(recordDir);
    const record = findReviewRecord(records, base, target.tree);
    const requiredVerdict = releaseCfg.requireVerdict ?? 'accept';
    const decision = releaseReviewDecision({ scope, record, requiredVerdict });
    if (args.json) {
      return finish({
        status: decision.status,
        ok: decision.ok,
        tag: args.tag ?? null,
        commit: target.commit,
        tree: target.tree,
        base,
        baseRef,
        scope: { needed: scope.needed, reasons: scope.reasons },
        record,
        problems: decision.reasons,
      });
    }
    if (decision.status === 'skip') {
      console.log(`[release-review] skip - no review required (${scope.reasons.join('; ')}).`);
      return 0;
    }
    if (decision.status === 'accepted') {
      console.log(
        `[release-review] ok - review record accepted for tree ${target.tree.slice(0, 12)} (base ${base.slice(0, 12)}, verdict ${record.verdict}).`,
      );
      return 0;
    }
    printBlocked({ args, target, baseRef, base, scope, decision, recordDir, record });
    return 1;
  } catch (err) {
    if (args.json) return finish({ status: 'error', ok: false, error: err.message });
    console.error(`[x] release-review: ${err.message}`);
    return 1;
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) process.exit(main());
