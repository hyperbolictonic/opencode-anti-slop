#!/usr/bin/env node
/**
 * record-review.mjs
 *
 * Write the review verdict that release-review.mjs checks before a tag push.
 * Run it after the code-reviewer subagent returns: the record is keyed to the
 * base merge-base and the exact git tree of the reviewed tree. A clean tree
 * equals HEAD^{tree}; uncommitted changes are hashed without touching the index
 * (commit them unchanged and the recorded tree still matches).
 *
 * Usage:
 *   node record-review.mjs --verdict accept [--must-fix 0] [--unresolved 0]
 *        [--base <ref>] [--head <rev>] [--tree <sha>] [--dir <dir>]
 *        [--reviewed-at <ISO time>] [--json]
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { gateArgs } from './cli.mjs';
import { loadConfig } from './config.mjs';
import {
  DEFAULT_RECORD_DIR,
  resolveReleaseBase,
  resolveTargetTree,
  workingTreeTree,
  writeReviewRecord,
} from './release-review.mjs';

const USAGE =
  'Usage: node record-review.mjs --verdict <accept|accept-with-fixes|reject> [--must-fix N] [--unresolved N]\n' +
  '       [--base <ref>] [--head <rev>] [--tree <sha>] [--dir <dir>] [--reviewed-at <ISO time>] [--json]\n' +
  'Records the code-reviewer verdict for the exact base + tree that release-review.mjs checks on tag pushes.';

function fail(message) {
  console.error(`[x] record-review: ${message}`);
  return 1;
}

function warnIfNotIgnored(recordDir) {
  const relDir = path.relative(process.cwd(), path.resolve(recordDir)).split(path.sep).join('/');
  if (!relDir || relDir.startsWith('..')) return;
  if (spawnSync('git', ['check-ignore', '-q', '--', relDir], { cwd: process.cwd() }).status === 0) return;
  console.error(
    `[warn] recordDir '${recordDir}' is not gitignored; keep records untracked so the reviewed tree hash stays stable.`,
  );
}

function main() {
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage: USAGE,
    spec: {
      '--verdict': 'string',
      '--must-fix': 'number',
      '--unresolved': 'number',
      '--base': 'string',
      '--head': 'string',
      '--tree': 'string',
      '--dir': 'string',
      '--reviewed-at': 'string',
      '--json': 'flag',
    },
    defaults: {},
  });
  if (!args.verdict || !String(args.verdict).trim()) {
    return fail('--verdict is required (for example --verdict accept).');
  }
  const mustFix = args.mustFix ?? 0;
  const unresolved = args.unresolved ?? 0;
  if (!Number.isInteger(mustFix) || mustFix < 0) return fail('--must-fix must be a non-negative integer.');
  if (!Number.isInteger(unresolved) || unresolved < 0) {
    return fail('--unresolved must be a non-negative integer.');
  }

  const config = loadConfig();
  const releaseCfg = config.release ?? {};
  const recordDir = args.dir ?? releaseCfg.recordDir ?? DEFAULT_RECORD_DIR;
  try {
    const head = resolveTargetTree(args.head ?? 'HEAD');
    let tree;
    let cleanWorkingTree = false;
    if (args.tree) {
      tree = String(args.tree).trim().toLowerCase();
    } else if (args.head) {
      tree = head.tree;
    } else {
      tree = workingTreeTree(process.cwd(), [recordDir]);
      cleanWorkingTree = tree === head.tree;
    }
    if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(tree)) {
      return fail(`--tree must be a full git tree hash (got '${tree}').`);
    }
    const baseRef = args.base ?? releaseCfg.baseRef ?? 'origin/master';
    const base = resolveReleaseBase(baseRef, head.commit, {
      fallbackToParent: Boolean(args.tree || args.head || cleanWorkingTree),
    });
    const record = {
      base,
      head: head.commit,
      tree,
      verdict: String(args.verdict).trim(),
      mustFix,
      unresolved,
      reviewedAt: args.reviewedAt ?? new Date().toISOString(),
    };
    const file = writeReviewRecord(recordDir, record);
    warnIfNotIgnored(recordDir);
    if (args.json) {
      console.log(JSON.stringify({ ...record, file }));
    } else {
      console.log(
        `[ok] wrote review record ${path.relative(process.cwd(), file)} (verdict ${record.verdict}, tree ${tree.slice(0, 12)}, base ${base.slice(0, 12)}).`,
      );
    }
    return 0;
  } catch (err) {
    return fail(err.message);
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) process.exit(main());
