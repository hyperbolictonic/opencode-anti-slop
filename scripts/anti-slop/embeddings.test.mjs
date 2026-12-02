/**
 * Tests for the embeddings client: request shape, batching, ordering, the
 * missing-key guard, and the cosine ranking. No network: fetch is injected.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMBEDDING_DEFAULTS,
  cosine,
  embedCorpus,
  embedTexts,
  entryText,
  opencodeSessionKey,
  rankWithCorpus,
} from './embeddings.mjs';

/** A fake OpenAI-compatible endpoint: one vector per input, derived from the text. */
function fakeFetch(calls = []) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, model: body.model, input: body.input.length, dimensions: body.dimensions });
    const data = body.input.map((text, index) => ({ index, embedding: vectorFor(text) }));
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
}

/** Deterministic 4-dim vector: presence of a keyword per axis. */
function vectorFor(text) {
  const lower = String(text).toLowerCase();
  return [
    lower.includes('chat') ? 1 : 0,
    lower.includes('dialog') ? 1 : 0,
    lower.includes('image') ? 1 : 0,
    lower.includes('report') ? 1 : 0,
  ];
}

test('embedTexts: posts to the endpoint, sends the key, keeps input order', async () => {
  const calls = [];
  const vectors = await embedTexts(['chat with an agent', 'render a report'], {}, { key: 'k', fetch: fakeFetch(calls) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, EMBEDDING_DEFAULTS.model);
  assert.equal(calls[0].input, 2);
  assert.equal(vectors.length, 2);
  assert.deepEqual(vectors[0], vectorFor('chat with an agent'));
  assert.deepEqual(vectors[1], vectorFor('render a report'));
});

test('embedTexts: batches long input and forwards dimensions', async () => {
  const calls = [];
  const texts = Array.from({ length: 130 }, (_, i) => `item ${i}`);
  const vectors = await embedTexts(texts, { batch: 64, dim: 256 }, { key: 'k', fetch: fakeFetch(calls) });
  assert.equal(vectors.length, 130);
  assert.deepEqual(calls.map((call) => call.input), [64, 64, 2]);
  assert.ok(calls.every((call) => call.dimensions === 256));
});

test('embedTexts: no key is an error, never an empty result', async () => {
  await assert.rejects(
    () => embedTexts(['x'], { apiKeyEnv: 'ANTISLOP_TEST_MISSING_KEY', useSession: false }, { fetch: fakeFetch() }),
    /No embedding credential/,
  );
});

test('embedTexts: a non-200 response throws with the status', async () => {
  const failing = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(() => embedTexts(['x'], {}, { key: 'k', fetch: failing }), /HTTP 403/);
});

test('embedTexts: a short response is an error, not a misaligned corpus', async () => {
  const short = async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) });
  await assert.rejects(() => embedTexts(['a', 'b'], {}, { key: 'k', fetch: short }), /returned 0 vectors for 2/);
});

test('cosine: identical is 1, orthogonal is 0, zero vector is 0', () => {
  assert.ok(Math.abs(cosine([1, 2], [1, 2]) - 1) < 1e-12);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
});

test('embedCorpus + rankWithCorpus: the nearest entry wins without re-embedding the corpus', async () => {
  const entries = [
    { id: 'chat', name: 'ChatPane', summary: 'Start a chat with an agent.' },
    { id: 'dialog', name: 'SettingsDialog', summary: 'Open the settings dialog.' },
    { id: 'image', name: 'Avatar', summary: 'Render an image at a size.' },
  ];
  const calls = [];
  const corpus = await embedCorpus(entries, {}, { key: 'k', fetch: fakeFetch(calls) });
  const ranked = await rankWithCorpus(corpus, 'open the settings dialog', {}, { key: 'k', fetch: fakeFetch(calls) });

  assert.equal(ranked[0].id, 'dialog');
  assert.equal(calls.length, 2, 'one call for the corpus, one for the job');
  assert.equal(entryText(entries[0]), 'ChatPane: Start a chat with an agent.');
});

test('opencodeSessionKey: a valid session is used, an expired or absent one is not', () => {
  const stored = (access, expires) =>
    JSON.stringify([{ integrationID: 'opencode', active: true, value: { access, expires } }]);
  const future = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 60_000).toISOString();

  assert.equal(opencodeSessionKey({ exportJson: () => stored('tok', future) }), 'tok');
  assert.equal(opencodeSessionKey({ exportJson: () => stored('tok', past) }), undefined, 'expired: ask for a login');
  assert.equal(opencodeSessionKey({ exportJson: () => stored('tok', undefined) }), 'tok', 'no expiry means usable');
  assert.equal(opencodeSessionKey({ exportJson: () => '[]' }), undefined);
  assert.equal(opencodeSessionKey({ exportJson: () => 'not json' }), undefined);
});

test('embedTexts: the stored session is the credential when no key is configured', async () => {
  let authorization;
  const fetchImpl = async (_url, init) => {
    authorization = init.headers.Authorization;
    return { ok: true, status: 200, json: async () => ({ data: [{ index: 0, embedding: [1, 0] }] }) };
  };
  await embedTexts(
    ['x'],
    { apiKeyEnv: 'ANTISLOP_TEST_MISSING_KEY' },
    {
      fetch: fetchImpl,
      exportJson: () =>
        JSON.stringify([{ integrationID: 'opencode', active: true, value: { access: 'session-token' } }]),
    },
  );
  assert.equal(authorization, 'Bearer session-token');
});

test('embedTexts: an explicit key still wins over the session', async () => {
  let authorization;
  const fetchImpl = async (_url, init) => {
    authorization = init.headers.Authorization;
    return { ok: true, status: 200, json: async () => ({ data: [{ index: 0, embedding: [1, 0] }] }) };
  };
  await embedTexts(
    ['x'],
    { apiKey: 'explicit-key' },
    { fetch: fetchImpl, exportJson: () => JSON.stringify([{ integrationID: 'opencode', value: { access: 'session' } }]) },
  );
  assert.equal(authorization, 'Bearer explicit-key');
});

test('entryText: summary by default, code and both when asked', () => {
  const entry = { name: 'FileViewer', summary: 'The selected workspace file.' };
  const excerpt = 'export function FileViewer({ path }) {\n  ...\n}';
  assert.equal(entryText(entry), 'FileViewer: The selected workspace file.');
  assert.equal(entryText(entry, 'code', excerpt), `FileViewer\n${excerpt}`);
  assert.equal(
    entryText(entry, 'both', excerpt),
    `FileViewer: The selected workspace file.\n\n${excerpt}`,
  );
});

test('embedCorpus: deps.text chooses the entry text, batching stays the same', async () => {
  const seen = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    seen.push(...body.input);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: body.input.map((_text, index) => ({ index, embedding: [1, 0] })),
      }),
    };
  };
  const entries = [{ name: 'A', summary: 'first' }, { name: 'B', summary: 'second' }];
  await embedCorpus(entries, { apiKey: 'k' }, { fetch: fetchImpl, text: (entry) => `CODE:${entry.name}` });
  assert.deepEqual(seen, ['CODE:A', 'CODE:B']);
});
