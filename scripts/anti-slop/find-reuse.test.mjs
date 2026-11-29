/**
 * Tests for the reuse finder: registry build (surfaces, exports, dependencies,
 * no duplicate entries), lexical ranking, decision parsing, advice bands and
 * the semantic fallback when no OpenCode CLI is reachable.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  advise,
  askOpencode,
  buildDecisionBody,
  buildRegistry,
  parseDecision,
  rankReuse,
  shortlist,
} from './find-reuse.mjs';

const GATE = fileURLToPath(new URL('./find-reuse.mjs', import.meta.url));

/** Fixture repo with one surface, one plain export and one dependency. */
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-reuse-'));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(
    path.join(root, 'src', 'dialogs.tsx'),
    [
      '/**',
      ' * Pick agents and open a conversation.',
      ' * @surface conversation.start - Pick agents and open a conversation; inviting extras makes it a chat.',
      ' */',
      'export function NewSessionDialog() { return null }',
      '',
    ].join('\n'),
  );
  writeFileSync(
    path.join(root, 'src', 'format.ts'),
    '/** Format a date for display in the user locale. */\nexport function formatDate(value) { return value; }\n',
  );
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'fixture', dependencies: { zod: '^3.0.0' } }),
  );
  return root;
}

test('buildRegistry: surfaces, exports and dependencies; the surface is not listed twice', () => {
  const root = fixture();
  try {
    const entries = buildRegistry(root, { src: 'src' });
    const ids = entries.map((e) => e.id);
    assert.ok(ids.includes('surface:conversation.start'));
    assert.ok(ids.includes('export:format.ts#formatDate'));
    assert.ok(ids.includes('dependency:zod'));
    assert.equal(
      ids.filter((id) => id.includes('NewSessionDialog')).length,
      0,
      'a declared surface must not also appear as an export',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('rankReuse: the described job picks the matching entry', () => {
  const root = fixture();
  try {
    const ranked = rankReuse(buildRegistry(root, { src: 'src' }), 'start a chat with an agent');
    assert.equal(ranked[0].id, 'surface:conversation.start');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('shortlist: every surface survives a zero-overlap paraphrase', () => {
  const entries = [
    ...Array.from({ length: 20 }, (_, i) => ({
      kind: 'export',
      id: `export:f${i}.ts#helper${i}`,
      capability: `helper${i}`,
      name: `helper${i}`,
      summary: 'A helper that matches the job words exactly.',
    })),
    {
      kind: 'surface',
      id: 'surface:session.rename',
      capability: 'session.rename',
      name: 'SessionRenameDialog',
      summary: 'Rename a session.',
    },
  ];
  const chosen = shortlist(entries, 'change the title of an old chat');
  assert.ok(
    chosen.some((e) => e.id === 'surface:session.rename'),
    'the model cannot pick a surface that the lexical shortlist dropped',
  );
});

test('buildDecisionBody: candidates plus an explicit none, on the opencode provider', () => {
  const body = buildDecisionBody('do a thing', [
    { id: 'surface:a', kind: 'surface', name: 'ADialog', summary: 'A thing.' },
  ], 'jev-1.14');
  assert.equal(body.model.providerID, 'opencode');
  assert.equal(body.model.id, 'jev-1.14');
  const values = body.questions[0].choices.map((c) => c.value);
  assert.deepEqual(values, ['surface:a', 'none_of_these']);
});

test('parseDecision: choice, probabilities and cost', () => {
  const parsed = parseDecision({
    answers: [
      {
        type: 'choice',
        name: 'match',
        choice: 'surface:a',
        confidence: 0.8,
        probabilities: [
          { value: 'surface:a', probability: 0.8 },
          { value: 'none_of_these', probability: 0.2 },
        ],
      },
    ],
    cost: 0.00001,
  });
  assert.equal(parsed.chosen, 'surface:a');
  assert.equal(parsed.probability, 0.8);
  assert.equal(parsed.cost, 0.00001);
});

test('advise: none, confident, ambiguous and weak choices map to different advice', () => {
  const candidates = [{ id: 'surface:a', name: 'ADialog', file: 'a.tsx', line: 1 }];
  assert.equal(advise({ chosen: 'none_of_these', probability: 1 }, candidates).verdict, 'new');
  assert.equal(advise({ chosen: 'surface:a', probability: 0.9 }, candidates).verdict, 'reuse');
  assert.equal(advise({ chosen: 'surface:a', probability: 0.5 }, candidates).verdict, 'ambiguous');
  assert.equal(advise({ chosen: 'surface:a', probability: 0.2 }, candidates).verdict, 'new');
  assert.equal(advise({ chosen: 'surface:b', probability: 0.9 }, candidates).verdict, 'new');
});

test('askOpencode: a missing runner is a clear error, not a crash', () => {
  assert.throws(
    () => askOpencode(buildDecisionBody('x', [], 'jev-1.14'), { runner: null }),
    /opencode CLI not found/,
  );
});

test('CLI: --semantic falls back to lexical when no OpenCode is reachable', () => {
  const root = fixture();
  try {
    const env = { ...process.env, PATH: '', Path: '', OPENCODE_BIN: '' };
    const run = spawnSync(process.execPath, [GATE, '--semantic', 'start a chat'], {
      cwd: root,
      encoding: 'utf8',
      env,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /semantic unavailable|semantic pass skipped/);
    assert.match(run.stdout, /surface:conversation\.start/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
