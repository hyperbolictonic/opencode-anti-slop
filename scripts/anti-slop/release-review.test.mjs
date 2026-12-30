/**
 * Tests for the opt-in release gate: tag filtering, record validation, tree
 * identity, the record writer and the pre-tag CLI behavior in real git repos.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  evaluateReviewRecord,
  findReviewRecord,
  readReviewRecords,
  releaseReviewDecision,
  tagMatches,
  workingTreeTree,
  writeReviewRecord,
} from './release-review.mjs';
import { loadConfig } from './config.mjs';

const GATE = fileURLToPath(new URL('./release-review.mjs', import.meta.url));
const RECORD = fileURLToPath(new URL('./record-review.mjs', import.meta.url));

test('tagMatches: refs/tags prefix and glob pattern', () => {
  assert.equal(tagMatches('v1.2.3'), true);
  assert.equal(tagMatches('refs/tags/v0.7.21', 'v*'), true);
  assert.equal(tagMatches('release-1', 'v*'), false);
  assert.equal(tagMatches('release/1.0', 'release/*'), true);
});

test('evaluateReviewRecord: accept needs verdict match, mustFix 0 and unresolved 0', () => {
  const ok = { verdict: 'accept', mustFix: 0, unresolved: 0 };
  assert.deepEqual(evaluateReviewRecord(ok), { acceptable: true, problems: [] });
  assert.equal(evaluateReviewRecord({ ...ok, verdict: 'accept-with-fixes' }).acceptable, false);
  assert.equal(evaluateReviewRecord({ ...ok, mustFix: 1 }).acceptable, false);
  assert.equal(evaluateReviewRecord({ ...ok, unresolved: 2 }).acceptable, false);
  assert.equal(evaluateReviewRecord({ verdict: 'accept' }).acceptable, false, 'missing counts fail');
  assert.equal(evaluateReviewRecord(null).acceptable, false);
  assert.equal(evaluateReviewRecord({ ...ok, verdict: 'signed' }, 'signed').acceptable, true);
});

test('releaseReviewDecision: skip, missing, rejected and accepted', () => {
  const scope = { needed: true, reasons: ['3 files (threshold 2)'] };
  assert.equal(releaseReviewDecision({ scope: { needed: false, reasons: ['docs-only'] }, record: null }).status, 'skip');
  assert.equal(releaseReviewDecision({ scope, record: null }).status, 'missing');
  assert.equal(
    releaseReviewDecision({ scope, record: { verdict: 'accept-with-fixes', mustFix: 1, unresolved: 0 } }).status,
    'rejected',
  );
  const accepted = releaseReviewDecision({ scope, record: { verdict: 'accept', mustFix: 0, unresolved: 0 } });
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.ok, true);
});

test('records: reads JSON files, ignores malformed ones and picks the latest match', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-records-'));
  try {
    const older = { base: 'a'.repeat(40), tree: 'b'.repeat(40), verdict: 'reject', mustFix: 1, unresolved: 0, reviewedAt: '2026-01-01T00:00:00Z' };
    const newer = { base: 'a'.repeat(40), tree: 'b'.repeat(40), verdict: 'accept', mustFix: 0, unresolved: 0, reviewedAt: '2026-01-02T00:00:00Z' };
    writeReviewRecord(dir, older);
    writeFileSync(path.join(dir, 'newer.json'), JSON.stringify(newer));
    writeFileSync(path.join(dir, 'broken.json'), '{not json');
    const records = readReviewRecords(dir);
    assert.equal(records.length, 2);
    const hit = findReviewRecord(records, 'a'.repeat(40), 'b'.repeat(40));
    assert.equal(hit.verdict, 'accept', 'the latest reviewedAt wins');
    assert.equal(findReviewRecord(records, 'a'.repeat(40), 'c'.repeat(40)), null);
    assert.deepEqual(readReviewRecords(path.join(dir, 'missing-dir')), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function gitFixture(config = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-release-'));
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  git('init', '-q');
  writeFileSync(path.join(dir, '.gitignore'), '.anti-slop/\n');
  writeFileSync(path.join(dir, 'base.ts'), 'export const a = 1;\n');
  writeFileSync(
    path.join(dir, 'anti-slop.config.json'),
    JSON.stringify({
      release: {
        enabled: true,
        tagPattern: 'v*',
        requireVerdict: 'accept',
        recordDir: '.anti-slop/reviews',
        baseRef: 'origin/master',
        ...(config.release ?? {}),
      },
      review: { maxFiles: 2, ...(config.review ?? {}) },
    }),
  );
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD').stdout.trim();
  git('update-ref', 'refs/remotes/origin/master', base);
  return { dir, git, base };
}

function changeAndTag(ctx, tag = 'v1.0.0') {
  for (const name of ['a', 'b', 'c']) {
    writeFileSync(path.join(ctx.dir, `${name}.ts`), `export const ${name} = 1;\n`);
  }
  ctx.git('add', '.');
  ctx.git('commit', '-q', '-m', 'change');
  ctx.git('tag', tag);
  return ctx.git('rev-parse', 'HEAD').stdout.trim();
}

function run(dir, script, args = []) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('CLI: missing record blocks the tag; recording accept unblocks it; a fix invalidates it', () => {
  const ctx = gitFixture();
  try {
    const commit = changeAndTag(ctx);
    const missing = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /release-review: blocked - tag v1\.0\.0/);
    assert.match(missing.stderr, /3 files \(threshold 2\)/);
    assert.match(missing.stderr, /Run the review: \/review /);
    assert.match(missing.stderr, /record-review\.mjs --verdict accept --must-fix 0 --unresolved 0/);

    const json = run(ctx.dir, GATE, ['--tag', 'v1.0.0', '--json']);
    assert.equal(json.status, 1);
    assert.equal(JSON.parse(json.stdout).status, 'missing');

    const recorded = run(ctx.dir, RECORD, ['--verdict', 'accept']);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.match(recorded.stdout, /wrote review record/);
    const ok = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /review record accepted/);

    // A post-review fix changes the tree, so the old record no longer matches.
    writeFileSync(path.join(ctx.dir, 'a.ts'), 'export const a = 2;\n');
    ctx.git('add', '.');
    ctx.git('commit', '-q', '-m', 'fix after review');
    ctx.git('tag', '-f', 'v1.0.0');
    const stale = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(stale.status, 1, 'fixing after review invalidates the record');
    assert.match(stale.stderr, /No review record/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('CLI: accept-with-fixes and open mustFix items are rejected; fixes need a fresh accept', () => {
  const ctx = gitFixture();
  try {
    changeAndTag(ctx);
    const fixes = run(ctx.dir, RECORD, ['--verdict', 'accept-with-fixes', '--must-fix', '2']);
    assert.equal(fixes.status, 0, fixes.stderr);
    const rejected = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /verdict "accept-with-fixes" \(required "accept"\)/);
    assert.match(rejected.stderr, /mustFix 2 \(must be 0\)/);

    const open = run(ctx.dir, RECORD, ['--verdict', 'accept', '--unresolved', '1']);
    assert.equal(open.status, 0, open.stderr);
    const rejected2 = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(rejected2.status, 1);
    assert.match(rejected2.stderr, /unresolved 1 \(must be 0\)/);

    assert.equal(run(ctx.dir, RECORD, ['--verdict', 'accept']).status, 0);
    assert.equal(run(ctx.dir, GATE, ['--tag', 'v1.0.0']).status, 0);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('CLI: a tag whose scope needs no review passes without a record; other tags and disabled pass', () => {
  const ctx = gitFixture();
  try {
    ctx.git('tag', 'v0.0.1', ctx.base);
    const skip = run(ctx.dir, GATE, ['--tag', 'v0.0.1']);
    assert.equal(skip.status, 0, skip.stderr);
    assert.match(skip.stdout, /\[release-review\] skip - no review required/);

    const nonMatch = run(ctx.dir, GATE, ['--tag', 'release-1']);
    assert.equal(nonMatch.status, 0, nonMatch.stderr);
    assert.match(nonMatch.stdout, /does not match release\.tagPattern/);

    const commit = run(ctx.dir, GATE, ['--commit', ctx.base]);
    assert.equal(commit.status, 0, commit.stderr);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('CLI: a tag on origin/master falls back to the parent instead of an empty diff', () => {
  const ctx = gitFixture();
  try {
    const commit = changeAndTag(ctx);
    ctx.git('update-ref', 'refs/remotes/origin/master', commit);
    const blocked = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(blocked.status, 1, 'a tag at origin/master must still be scoped');
    assert.match(blocked.stderr, /3 files \(threshold 2\)/);
    assert.equal(run(ctx.dir, RECORD, ['--verdict', 'accept']).status, 0);
    const passed = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(passed.status, 0, passed.stderr);
    assert.match(passed.stdout, /review record accepted/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('CLI: review.enabled false and explicit --base are respected', () => {
  const ctx = gitFixture({ release: { baseRef: 'origin/nope' } });
  try {
    const commit = changeAndTag(ctx);
    const base = ctx.base;
    const recorded = run(ctx.dir, RECORD, ['--verdict', 'accept', '--base', base]);
    assert.equal(recorded.status, 0, recorded.stderr);
    const explicit = run(ctx.dir, GATE, ['--tag', 'v1.0.0', '--base', base]);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.match(explicit.stdout, /review record accepted/);
    assert.equal(commit.length, 40);

    writeFileSync(
      path.join(ctx.dir, 'anti-slop.config.json'),
      JSON.stringify({
        release: { enabled: true, tagPattern: 'v*', baseRef: base },
        review: { enabled: false, maxFiles: 2 },
      }),
    );
    const skipped = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(skipped.status, 0, skipped.stderr);
    assert.match(skipped.stdout, /review\.enabled is false/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('record-review: dirty tree under an origin/master that contains HEAD records the child base', () => {
  const ctx = gitFixture();
  try {
    writeFileSync(path.join(ctx.dir, 'second.ts'), 'export const second = 1;\n');
    ctx.git('add', '.');
    ctx.git('commit', '-q', '-m', 'second base');
    const head = ctx.git('rev-parse', 'HEAD').stdout.trim();
    ctx.git('update-ref', 'refs/remotes/origin/master', head);

    writeFileSync(path.join(ctx.dir, 'second.ts'), 'export const second = 2;\n');
    for (const name of ['a', 'b', 'c']) {
      writeFileSync(path.join(ctx.dir, `${name}.ts`), `export const ${name} = 1;\n`);
    }
    const recorded = run(ctx.dir, RECORD, ['--verdict', 'accept']);
    assert.equal(recorded.status, 0, recorded.stderr);
    const files = readdirSync(path.join(ctx.dir, '.anti-slop', 'reviews'));
    const record = JSON.parse(readFileSync(path.join(ctx.dir, '.anti-slop', 'reviews', files[0]), 'utf8'));
    assert.equal(record.base, head, 'the future child commit is based on HEAD, not HEAD~1');

    ctx.git('add', '.');
    ctx.git('commit', '-q', '-m', 'reviewed dirty tree');
    ctx.git('tag', 'v1.0.0');
    const gate = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(gate.status, 0, gate.stderr);
    assert.match(gate.stdout, /review record accepted/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('record-review: a non-ignored recordDir never enters the working tree hash', () => {
  const ctx = gitFixture({ release: { recordDir: 'reviews' } });
  try {
    writeFileSync(path.join(ctx.dir, 'base.ts'), 'export const a = 2;\n');
    for (const name of ['a', 'b', 'c']) {
      writeFileSync(path.join(ctx.dir, `${name}.ts`), `export const ${name} = 1;\n`);
    }
    const first = run(ctx.dir, RECORD, ['--verdict', 'accept']);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stderr, /not gitignored/);
    const files = readdirSync(path.join(ctx.dir, 'reviews'));
    const before = JSON.parse(readFileSync(path.join(ctx.dir, 'reviews', files[0]), 'utf8')).tree;
    const second = run(ctx.dir, RECORD, ['--verdict', 'accept']);
    assert.equal(second.status, 0, second.stderr);
    const after = JSON.parse(readFileSync(path.join(ctx.dir, 'reviews', files[0]), 'utf8')).tree;
    assert.equal(after, before, 'the existing record file must not change the tree hash');

    ctx.git('add', '--', '.', ':!reviews');
    ctx.git('commit', '-q', '-m', 'reviewed without records');
    ctx.git('tag', 'v1.0.0');
    const gate = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(gate.status, 0, gate.stderr);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('config: a non-object release section warns loudly and does not crash', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-release-cfg-'));
  const original = process.cwd();
  const errors = [];
  const originalError = console.error;
  try {
    writeFileSync(path.join(dir, 'anti-slop.config.json'), JSON.stringify({ release: null }));
    process.chdir(dir);
    console.error = (...args) => errors.push(args.join(' '));
    assert.deepEqual(loadConfig(), { release: null });
    assert.match(errors.join('\n'), /release must be an object/);
  } finally {
    console.error = originalError;
    process.chdir(original);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: release.enabled false (or absent) is a pass', () => {
  const ctx = gitFixture({ release: { enabled: false } });
  try {
    changeAndTag(ctx);
    const disabled = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(disabled.status, 0, disabled.stderr);
    assert.match(disabled.stdout, /\[release-review\] disabled/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('record-review: a dirty working tree hashes without touching the index; committing it matches', () => {
  const ctx = gitFixture();
  try {
    const cleanTree = workingTreeTree(ctx.dir);
    const headTree = ctx.git('rev-parse', 'HEAD^{tree}').stdout.trim();
    assert.equal(cleanTree, headTree);

    writeFileSync(path.join(ctx.dir, 'base.ts'), 'export const a = 2;\n');
    writeFileSync(path.join(ctx.dir, 'new.ts'), 'export const n = 1;\n');
    for (const name of ['a', 'b', 'c']) {
      writeFileSync(path.join(ctx.dir, `${name}.ts`), `export const ${name} = 1;\n`);
    }
    const statusBefore = ctx.git('status', '--porcelain').stdout;
    const dirtyTree = workingTreeTree(ctx.dir);
    assert.notEqual(dirtyTree, headTree);
    assert.equal(ctx.git('status', '--porcelain').stdout, statusBefore, 'temp index must not touch the real index');

    const recorded = run(ctx.dir, RECORD, ['--verdict', 'accept']);
    assert.equal(recorded.status, 0, recorded.stderr);
    ctx.git('add', '.');
    ctx.git('commit', '-q', '-m', 'reviewed dirty tree');
    assert.equal(ctx.git('rev-parse', 'HEAD^{tree}').stdout.trim(), dirtyTree);
    ctx.git('tag', 'v1.0.0');
    const gate = run(ctx.dir, GATE, ['--tag', 'v1.0.0']);
    assert.equal(gate.status, 0, gate.stderr);
    assert.match(gate.stdout, /review record accepted/);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('record-review: rejects missing verdict, bad counts and a non-hash tree', () => {
  const ctx = gitFixture();
  try {
    assert.equal(run(ctx.dir, RECORD, []).status, 1);
    assert.equal(run(ctx.dir, RECORD, ['--verdict', 'accept', '--must-fix', '-1']).status, 1);
    assert.equal(run(ctx.dir, RECORD, ['--verdict', 'accept', '--tree', 'not-a-tree']).status, 1);
    assert.equal(existsSync(path.join(ctx.dir, '.anti-slop', 'reviews')), false);
  } finally {
    rmSync(ctx.dir, { recursive: true, force: true });
  }
});
