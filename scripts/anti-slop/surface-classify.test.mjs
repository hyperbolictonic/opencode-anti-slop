/**
 * Tests for the narrow model filter: response parsing (valid and unquoted),
 * evidence verification, cache reuse and the graceful fallback when no model
 * answers. No network: the chat call is injected.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  buildClassifyItems,
  classifyCandidates,
  parseDecisions,
  verifyDecisions,
} from './surface-classify.mjs';

const EXCERPT = 'export function hilBannerScript(request) {\n  const container = document.createElement("div");\n  container.id = "__kuang_hil_banner";\n}';

const items = [
  { id: 's1', file: 'main/hil/banner.ts', name: 'hilBannerScript', excerpt: EXCERPT, hash: 'h1' },
  { id: 's2', file: 'main/research/fetch.ts', name: 'CitationFetcher', excerpt: EXCERPT, hash: 'h2' },
];

test('parseDecisions: quoted JSON lines and unquoted model output both parse', () => {
  const quoted = '[{"id":"s1","surface":"yes","why":"banner","evidence":"container.id"}]';
  assert.deepEqual(parseDecisions(quoted).map((d) => d.id), ['s1']);

  const loose = '[{id:"s1",surface:yes,why:"banner",evidence:"container.id"}]';
  const [decision] = parseDecisions(loose);
  assert.equal(decision.id, 's1');
  assert.equal(decision.surface, 'yes');
});

test('verifyDecisions: a row without a verbatim quote is rejected', () => {
  const decisions = [
    { id: 's1', surface: 'yes', why: 'banner', evidence: 'container.id' },
    { id: 's2', surface: 'no', why: 'service', evidence: 'not in the excerpt' },
  ];
  const { byFile, rejected } = verifyDecisions(decisions, items);
  assert.ok(byFile.has('main/hil/banner.ts'));
  assert.equal(rejected.length, 1);
  assert.ok(!byFile.has('main/research/fetch.ts'));
});

test('buildClassifyItems: only system rows, one per file, with an excerpt', () => {
  const root = fixture({
    'src/main/hil/banner.ts': EXCERPT,
    'src/renderer/deck/hud.ts': 'export function initHud() {}',
  });
  const candidates = [
    { file: 'main/hil/banner.ts', name: 'hilBannerScript', reach: 'system', line: 1 },
    { file: 'main/hil/banner.ts', name: 'other', reach: 'system', line: 1 },
    { file: 'renderer/deck/hud.ts', name: 'initHud', reach: 'ui', line: 1 },
  ];
  const built = buildClassifyItems(candidates, path.join(root, 'src'));
  assert.equal(built.length, 1);
  assert.equal(built[0].file, 'main/hil/banner.ts');
  assert.match(built[0].excerpt, /hil_banner/);
  rmSync(root, { recursive: true, force: true });
});

test('classifyCandidates: drops the service, keeps the injected banner, caches', () => {
  const root = fixture({
    'src/main/hil/banner.ts': EXCERPT,
    'src/main/research/fetch.ts': EXCERPT,
    'src/renderer/deck/hud.ts': 'export function initHud() {}',
  });
  const srcAbs = path.join(root, 'src');
  const candidates = [
    { file: 'main/hil/banner.ts', name: 'hilBannerScript', reach: 'system', line: 1 },
    { file: 'main/research/fetch.ts', name: 'CitationFetcher', reach: 'system', line: 1 },
    { file: 'renderer/deck/hud.ts', name: 'initHud', reach: 'ui', line: 1 },
  ];
  let calls = 0;
  const askChat = () => {
    calls += 1;
    return [
      { id: 's1', surface: 'yes', why: 'injected banner', evidence: 'container.id' },
      { id: 's2', surface: 'no', why: 'service', evidence: 'document.createElement' },
    ]
      .map((d) => JSON.stringify(d))
      .join('\n');
  };

  const first = classifyCandidates(candidates, {
    srcAbs,
    deps: { askChat, models: ['fake/model'] },
  });
  assert.equal(first.mode, 'model');
  assert.deepEqual(
    first.candidates.map((c) => c.file).sort(),
    ['main/hil/banner.ts', 'renderer/deck/hud.ts'],
  );
  assert.equal(calls, 1);

  const cache = JSON.parse(readFileSync(path.join(root, '.anti-slop', 'candidates.json'), 'utf8'));
  assert.equal(cache.entries['main/research/fetch.ts::CitationFetcher'].surface, 'no');

  const second = classifyCandidates(candidates, {
    srcAbs,
    deps: { askChat, models: ['fake/model'] },
  });
  assert.equal(second.mode, 'cache');
  assert.equal(calls, 1, 'a cached run must not call the model again');
  rmSync(root, { recursive: true, force: true });
});

test('classifyCandidates: no model leaves the heuristic list unchanged', () => {
  const root = fixture({ 'src/main/hil/banner.ts': EXCERPT });
  const candidates = [{ file: 'main/hil/banner.ts', name: 'hilBannerScript', reach: 'system', line: 1 }];
  const result = classifyCandidates(candidates, {
    srcAbs: path.join(root, 'src'),
    deps: {
      askChat: () => {
        throw new Error('model unavailable');
      },
      models: ['fake/model'],
    },
  });
  assert.equal(result.mode, 'heuristic');
  assert.equal(result.candidates.length, 1);
  assert.match(result.note, /unavailable/);
  rmSync(root, { recursive: true, force: true });
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-classify-'));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}
