/**
 * Tests for the reuse eval scorer: precision@k, the rank of the expected entry,
 * and that the two rankings are scored independently.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { acceptedIds, unresolvedLabels, scoreRanking } from './eval-reuse.mjs';

const labels = [
  { job: 'job one', expected: 'export:a#one' },
  { job: 'job two', expected: 'export:b#two' },
  { job: 'job three', expected: 'export:c#three' },
];

const entry = (id) => ({ id });

test('scoreRanking: counts a hit inside k and records the rank', () => {
  const entries = [entry('export:a#one'), entry('export:b#two'), entry('export:c#three')];
  const rank = (all, job) => (job === 'job one' ? [...all] : [all[1], all[0]]);
  const score = scoreRanking(labels, rank, entries, 2);
  assert.equal(score.precisionAtK, 2 / 3);
  assert.deepEqual(score.rows.map((row) => row.hitAtK), [true, true, false]);
  assert.equal(score.rows[2].rank, null);
  assert.equal(score.recalledAt10, 2);
});

test('scoreRanking: an empty ranking scores zero, not a crash', () => {
  const score = scoreRanking(labels, () => [], [], 3);
  assert.equal(score.precisionAtK, 0);
  assert.equal(score.recalledAt10, 0);
  assert.deepEqual(score.rows[0].top, []);
});

test('scoreRanking: an array expected hits on any accepted id', () => {
  // A surface and the export it folds are both right answers to the same job.
  const setLabels = [{ job: 'open settings', expected: ['surface:settings.open', 'export:x#initSettings'] }];
  const entries = [entry('export:x#initSettings'), entry('other')];
  const score = scoreRanking(setLabels, () => entries, entries, 1);
  assert.equal(score.hits, 1);
  assert.equal(score.rows[0].rank, 1);
});

test('unresolvedLabels: a label whose ids the registry never emits is reported', () => {
  const entries = [entry('surface:settings.open'), entry('export:a#one')];
  const unresolved = unresolvedLabels(
    [
      { job: 'resolves', expected: 'surface:settings.open' },
      { job: 'folded export', expected: 'export:settings#initSettingsModal' },
      { job: 'one of two resolves', expected: ['export:settings#initSettingsModal', 'export:a#one'] },
    ],
    entries,
  );
  assert.deepEqual(unresolved, ['folded export']);
});

test('acceptedIds: expected plus also, in either shape', () => {
  assert.deepEqual(acceptedIds({ expected: 'a' }), ['a']);
  assert.deepEqual(acceptedIds({ expected: 'a', also: ['b', 'c'] }), ['a', 'b', 'c']);
  assert.deepEqual(acceptedIds({ expected: ['a', 'b'] }), ['a', 'b']);
});

test('scoreRanking: an "also" id counts as a hit for that job', () => {
  const setLabels = [{ job: 'quote a reply', expected: 'QuoteButton', also: ['TurnDiff'] }];
  const entries = [entry('TurnDiff'), entry('QuoteButton')];
  const score = scoreRanking(setLabels, () => entries, entries, 1);
  assert.equal(score.hits, 1, 'the alternate at rank 1 is acceptable');
});
