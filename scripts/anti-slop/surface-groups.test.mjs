/**
 * Tests for grouping proposals: purpose extraction, tolerant parsing, id
 * verification, caching and the empty answer when no model responds.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  buildGroupItems,
  parseGroups,
  purposeAbove,
  suggestGroups,
  verifyGroups,
} from './surface-groups.mjs';

const SOURCE = [
  '/**',
  ' * Wire the dialog.',
  ' * When to use: the HUD boot - wire the settings dialog.',
  ' */',
  'export function initSettingsModal() {}',
].join('\n');

test('purposeAbove: prefers the "When to use" line, strips the doc markers', () => {
  const lines = SOURCE.split('\n');
  assert.equal(purposeAbove(lines, 5), 'When to use: the HUD boot - wire the settings dialog.');
});

test('parseGroups: strict array and loose per-line objects both parse', () => {
  assert.deepEqual(
    parseGroups('[{"capability":"settings","ids":["g1","g2"]}]').map((g) => g.capability),
    ['settings'],
  );
  const loose = parseGroups('[{capability:"settings",ids:["g1","g2"]},{capability:"deck",ids:["g3","g4"]}]');
  assert.deepEqual(loose.map((g) => g.capability), ['settings', 'deck']);
});

test('verifyGroups: unknown ids and singletons are dropped, ids stay unique', () => {
  const items = ['g1', 'g2', 'g3'].map((id) => ({ id, file: `${id}.ts` }));
  const groups = verifyGroups(
    [
      { capability: 'settings', ids: ['g1', 'g2'] },
      { capability: 'solo', ids: ['g3'] },
      { capability: 'ghost', ids: ['g9'] },
      { capability: 'repeat', ids: ['g1', 'g3'] },
    ],
    items,
  );
  assert.deepEqual(groups.map((g) => g.capability), ['settings']);
  assert.deepEqual(groups[0].ids, ['g1', 'g2']);
});

test('buildGroupItems: one item per file, with the purpose line', () => {
  const root = fixture({ 'src/a.ts': SOURCE, 'src/b.ts': SOURCE });
  const items = buildGroupItems(
    [
      { file: 'a.ts', name: 'initSettingsModal', line: 5 },
      { file: 'a.ts', name: 'other', line: 5 },
      { file: 'b.ts', name: 'initOther', line: 5 },
    ],
    path.join(root, 'src'),
  );
  assert.deepEqual(items.map((item) => item.file), ['a.ts', 'b.ts']);
  assert.match(items[0].purpose, /settings dialog/);
  rmSync(root, { recursive: true, force: true });
});

test('suggestGroups: proposes, caches, and never groups from an empty answer', () => {
  const root = fixture({ 'src/a.ts': SOURCE, 'src/b.ts': SOURCE, 'src/c.ts': SOURCE });
  const srcAbs = path.join(root, 'src');
  const candidates = ['a.ts', 'b.ts', 'c.ts'].map((file) => ({ file, name: 'initX', line: 5 }));
  let calls = 0;
  const askChat = () => {
    calls += 1;
    return '[{"capability":"settings","ids":["g1","g2"],"why":"same dialog"}]';
  };

  const first = suggestGroups(candidates, { srcAbs, deps: { askChat, models: ['fake/model'] } });
  assert.equal(first.mode, 'model');
  assert.equal(first.groups.length, 1);
  assert.equal(calls, 1);

  const second = suggestGroups(candidates, { srcAbs, deps: { askChat, models: ['fake/model'] } });
  assert.equal(second.mode, 'cache');
  assert.equal(calls, 1);

  const none = suggestGroups(candidates, {
    srcAbs,
    deps: {
      askChat: () => 'nothing here',
      models: ['fake/model'],
      cache: null,
    },
  });
  assert.equal(none.mode, 'none');
  assert.deepEqual(none.groups, []);
  assert.match(none.note, /no grouping/);
  rmSync(root, { recursive: true, force: true });
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-groups-'));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}
