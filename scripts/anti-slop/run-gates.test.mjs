/**
 * Tests for the batched gate runner: the gate list stays complete, the skip
 * decision is conservative, and the tree fingerprint actually changes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { extraGates, GATES, gatesDecision, treeHash } from './run-gates.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('GATES: every listed gate script exists in this directory', () => {
  assert.ok(GATES.length >= 10);
  for (const gate of GATES) {
    assert.ok(existsSync(path.join(HERE, gate.script)), `${gate.script} is missing`);
  }
});

test('GATES: full-tree docs and modularity are excluded from the hook subset', () => {
  const hookGates = GATES.filter((gate) => gate.hook !== false).map((gate) => gate.name);
  assert.ok(!hookGates.includes('docs'), 'docs runs on staged files at pre-commit');
  assert.ok(!hookGates.includes('modularity'), 'modularity runs on staged files at pre-commit');
  assert.ok(hookGates.includes('duplicates'));
  assert.ok(hookGates.includes('encoding'));
});

test('gatesDecision: skips only an identical passing hash that covered every requested gate', () => {
  const state = { hash: 'abc', passed: true, gates: ['duplicates', 'encoding'] };
  assert.equal(gatesDecision(state, 'abc', false, ['duplicates']).skip, true);
  assert.equal(gatesDecision(state, 'xyz', false, ['duplicates']).skip, false);
  assert.equal(gatesDecision({ hash: 'abc' }, 'abc', false, ['duplicates']).skip, false, 'a failed run never skips');
  assert.equal(gatesDecision(null, 'abc', false, ['duplicates']).skip, false);
  assert.equal(gatesDecision(state, 'abc', true, ['duplicates']).skip, false);
  assert.equal(
    gatesDecision(state, 'abc', false, ['duplicates', 'docs']).skip,
    false,
    'a hook-subset pass must not satisfy a full run',
  );
});

test('treeHash: changes when a tracked file changes, and is stable otherwise', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-gates-'));
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  try {
    git(['init']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'test']);
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(['add', '.']);
    git(['commit', '-m', 'baseline']);

    const first = treeHash(dir);
    assert.equal(treeHash(dir), first, 'no change, same hash');

    writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    assert.notEqual(treeHash(dir), first, 'edited file changes the hash');

    // The runner's own state file must not invalidate the fingerprint.
    const beforeState = treeHash(dir);
    mkdirSync(path.join(dir, '.anti-slop'), { recursive: true });
    writeFileSync(path.join(dir, '.anti-slop', 'gates.json'), JSON.stringify({ passed: true }));
    assert.equal(treeHash(dir), beforeState, '.anti-slop/ is excluded from the hash');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
/** A throwaway git repo with a committed tree, written by node (UTF-8, no BOM). */
function tempRepo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-extra-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'test']);
  git(['add', '.']);
  git(['commit', '-m', 'fixture']);
  return { dir, git };
}

test('extraGates: an entry outside the repo or missing is an error, not a silent skip', () => {
  const { dir } = tempRepo({ 'src/a.ts': 'const a = 1;\nvoid a;\n' });
  try {
    writeFileSync(path.join(dir, 'escape.mjs'), 'process.exit(0);\n');
    writeFileSync(
      path.join(dir, 'anti-slop.config.json'),
      JSON.stringify({ gates: { extra: [{ name: 'escape', script: '../escape.mjs' }, { name: 'ghost', script: 'nope.mjs' }] } }),
    );
    const { gates, errors } = extraGates(dir);
    assert.equal(gates.length, 0);
    assert.equal(errors.length, 2);
    assert.match(errors.join('\n'), /outside the repo/);
    assert.match(errors.join('\n'), /script not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: gates.extra runs a repo-owned gate inside the same batch', () => {
  const { dir } = tempRepo({
    'src/a.ts': 'const a = 1;\nvoid a;\n',
    'scripts/probe.mjs': 'import { writeFileSync } from "node:fs";\nwriteFileSync("probe-ran.txt", process.argv.slice(2).join(","));\n',
    'anti-slop.config.json': JSON.stringify({ gates: { extra: [{ name: 'probe', script: 'scripts/probe.mjs', args: ['a', 'b'] }] } }),
  });
  try {
    const run = spawnSync(process.execPath, [path.join(HERE, 'run-gates.mjs'), '--force'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.equal(readFileSync(path.join(dir, 'probe-ran.txt'), 'utf8'), 'a,b');
    assert.match(run.stdout, /gates passed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: a failing extra gate blocks the batch and prints its output', () => {
  const { dir } = tempRepo({
    'src/a.ts': 'const a = 1;\nvoid a;\n',
    'scripts/probe.mjs': 'console.error("probe says no");\nprocess.exit(3);\n',
    'anti-slop.config.json': JSON.stringify({ gates: { extra: [{ name: 'probe', script: 'scripts/probe.mjs' }] } }),
  });
  try {
    const run = spawnSync(process.execPath, [path.join(HERE, 'run-gates.mjs'), '--force'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 3);
    assert.match(run.stderr, /probe says no/);
    assert.match(run.stderr, /FAILED at probe/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('baseline-growth: a grown baseline fails, a shrunk one passes', () => {
  const gate = path.join(HERE, 'check-baseline-growth.mjs');
  const { dir, git } = tempRepo({
    'anti-slop.baseline.json': JSON.stringify({ duplicates: { files: { 'a.ts': 10 } }, uiGuidelines: { files: { 'b.tsx': 2 } } }),
  });
  try {
    writeFileSync(
      path.join(dir, 'anti-slop.baseline.json'),
      JSON.stringify({ duplicates: { files: { 'a.ts': 12 } }, uiGuidelines: { files: { 'b.tsx': 2 } } }),
    );
    const grown = spawnSync(process.execPath, [gate, '--base', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(grown.status, 1);
    assert.match(grown.stderr, /grew 12 -> 14/);
    assert.match(grown.stderr, /duplicates: 10 -> 12/);

    writeFileSync(
      path.join(dir, 'anti-slop.baseline.json'),
      JSON.stringify({ duplicates: { files: { 'a.ts': 8 } }, uiGuidelines: { files: { 'b.tsx': 2 } } }),
    );
    const shrunk = spawnSync(process.execPath, [gate, '--base', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(shrunk.status, 0, shrunk.stderr);
    assert.match(shrunk.stdout, /did not grow/);
  } finally {
    void git;
    rmSync(dir, { recursive: true, force: true });
  }
});