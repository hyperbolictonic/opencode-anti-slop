#!/usr/bin/env node
/**
 * setup-embeddings.mjs — find which embedding providers this machine already
 * has, and record the one a person picks.
 *
 * One implementation for three callers: the installer's question, the
 * anti-slop-setup skill (an agent asks, then runs --use), and a manual run.
 * The choice goes to anti-slop.local.json, which is gitignored: which provider
 * someone pays for is a fact about them, not about the repo.
 *
 * It never picks a provider itself, never prints a key, and detection sends
 * nothing off the machine: it reads variable names and asks localhost.
 *
 * Usage: node scripts/anti-slop/setup-embeddings.mjs [--json]
 *        node scripts/anti-slop/setup-embeddings.mjs --use <provider|none> [--model <id>] [--shared]
 *        node scripts/anti-slop/setup-embeddings.mjs --test
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { gateArgs } from './cli.mjs';
import { embeddingOptions } from './config.mjs';
import { embedTexts, opencodeSessionKey } from './embeddings.mjs';
import { EMBEDDING_PROVIDERS, pickLocalModel } from './embedding-providers.mjs';
import { loadReuseConfig } from './reuse-decision.mjs';
import { isMainModule } from './rule-config.mjs';

const LOCAL_FILE = 'anti-slop.local.json';
const SHARED_FILE = 'anti-slop.config.json';

/** Model ids a local OpenAI-compatible server lists, or null when none answers in time. */
async function localModels(endpoint, fetchImpl) {
  try {
    const response = await fetchImpl(endpoint.replace(/\/embeddings$/, '/models'), {
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return null;
    return ((await response.json()).data ?? []).map((entry) => String(entry.id));
  } catch {
    return null;
  }
}

async function detectOne(id, provider, { env, fetchImpl, session }) {
  const row = { id, label: provider.label, paid: provider.paid, available: false, model: provider.models?.[0] ?? null };
  if (provider.models === null) {
    const ids = await localModels(provider.endpoint, fetchImpl);
    if (ids === null) return { ...row, found: 'not running' };
    const model = pickLocalModel(ids);
    if (!model) return { ...row, found: `running, no embedding model: ${provider.suggest}` };
    return { ...row, available: true, model, found: `running with ${model}` };
  }
  if (env[provider.keyEnv]) return { ...row, available: true, found: `${provider.keyEnv} is set` };
  if (id === 'opencode-go' && session()) return { ...row, available: true, found: 'signed in' };
  return { ...row, found: `no ${provider.keyEnv}` };
}

/**
 * What this machine can use for embeddings: one row per provider with
 * `available`, `paid`, `model` and why. Offer the rows; do not choose from them.
 */
export async function detectProviders({ env = process.env, fetchImpl = fetch, session = opencodeSessionKey } = {}) {
  return Promise.all(
    Object.entries(EMBEDDING_PROVIDERS).map(([id, provider]) => detectOne(id, provider, { env, fetchImpl, session })),
  );
}

/** The complete `reuse.embedding` section for a choice; every field explicit, so no older endpoint or key shows through. */
export function embeddingSection(id, model) {
  if (id === 'none') return { enabled: false };
  const provider = EMBEDDING_PROVIDERS[id];
  if (!isEmbeddingChoice(id)) throw new Error(`unknown provider "${id}": use ${[...Object.keys(EMBEDDING_PROVIDERS), 'none'].join(', ')}`);
  const models = model ? [model] : provider.models;
  if (!models) throw new Error(`${provider.label} has no embedding model yet: ${provider.suggest}, or name one with --model`);
  return {
    enabled: true,
    endpoint: provider.endpoint,
    models,
    ...(provider.keyEnv ? { apiKeyEnv: provider.keyEnv } : {}),
  };
}

/** True for a value `--embeddings` and `--use` accept. */
export function isEmbeddingChoice(id) {
  return id === 'none' || Object.hasOwn(EMBEDDING_PROVIDERS, id ?? '');
}

/** A config file as an object, `{}` when absent. Throws on unparsable JSON rather than losing it. */
function readConfig(file) {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`${path.basename(file)} is not valid JSON, so it was left alone: ${err.message}`);
  }
}

/** The `reuse` section saved in a repo, this machine's choices over the shared ones. */
export function readReuse(cwd) {
  return { ...readConfig(path.join(cwd, SHARED_FILE)).reuse, ...readConfig(path.join(cwd, LOCAL_FILE)).reuse };
}

/** Replace one `reuse` section in a config file, leaving every other key as it was. Throws on unparsable JSON. */
export function saveReuseChoice(name, section, { cwd = process.cwd(), shared = false } = {}) {
  const file = path.join(cwd, shared ? SHARED_FILE : LOCAL_FILE);
  const config = readConfig(file);
  config.reuse = { ...config.reuse, [name]: section };
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

const EMBEDDING_INTRO = 'Reuse search works offline by word matching. Embeddings also find a match described in other words:';

/** One line of a provider list: number, name, whether it can be used, and what it costs. */
export function describeProvider(row, index) {
  const cost = row.cost ?? (row.paid ? 'paid or metered' : 'free, stays on this machine');
  return `  ${index + 1}. ${row.label.padEnd(18)} ${row.available ? `yes  ${row.found}; ${cost}` : `no   ${row.found}`}`;
}

/** Ask which detected provider to use; resolves to a provider id, or null when nothing was chosen. */
export async function askProvider(rows, ask, intro = EMBEDDING_INTRO) {
  const usable = rows.filter((row) => row.available);
  if (usable.length === 0) return null;
  console.log(`\n${intro}`);
  usable.forEach((row, index) => console.log(describeProvider(row, index)));
  const answer = (await ask('Use one of these? [number, Enter = no] ')).trim();
  return usable[Number(answer) - 1]?.id ?? null;
}

/** `askProvider` at a real terminal; null without one, so CI and piped runs never block. `detect` runs only when there is someone to ask. */
export async function askAtTerminal(detect, intro) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  const rows = await detect();
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await askProvider(rows, (question) => rl.question(question), intro);
  } finally {
    rl.close();
  }
}

/**
 * The installer's step. An explicit choice is applied as given; otherwise it
 * asks at a terminal, once: a machine with a saved choice is not asked again.
 */
export async function offerEmbeddings({ target, choice = null, log = console.log }) {
  let id = choice;
  let rows = null;
  if (!id) {
    if (readReuse(target).embedding) return;
    id = await askAtTerminal(async () => (rows = await detectProviders()));
    if (!id) return;
  }
  await applyChoice(id, { cwd: target, rows, log });
}

async function applyChoice(id, { cwd, model = null, shared = false, rows = null, log = console.log }) {
  const provider = EMBEDDING_PROVIDERS[id];
  let chosen = model;
  if (provider && provider.models === null && !chosen) {
    const detected = rows ?? (await detectProviders());
    chosen = detected.find((row) => row.id === id)?.model ?? null;
  }
  const section = embeddingSection(id, chosen);
  const file = saveReuseChoice('embedding', section, { cwd, shared });
  log(`[ok] embeddings: ${id === 'none' ? 'off' : `${provider.label}, ${section.models[0]}`} (${path.basename(file)})`);
  if (provider) log('     Prove it with: node scripts/anti-slop/setup-embeddings.mjs --test');
}

/** One real embedding call with the active config, so "configured" is not mistaken for "working". */
async function testEmbedding() {
  const cfg = embeddingOptions(loadReuseConfig());
  if (!cfg.enabled) {
    console.log('[skip] embeddings are off; pick a provider with --use.');
    return 0;
  }
  const [vector] = await embedTexts(['close a dialog when the user presses escape'], cfg, { role: 'query' });
  console.log(`[ok] ${cfg.models[0] ?? 'default model'} answered with ${vector.length} dimensions.`);
  return 0;
}

const USAGE = [
  'Usage: node setup-embeddings.mjs [--json]                       what this machine can use',
  '       node setup-embeddings.mjs --use <provider|none> [--model <id>] [--shared]',
  '       node setup-embeddings.mjs --test                         one real call with the saved choice',
  `Providers: ${Object.keys(EMBEDDING_PROVIDERS).join(', ')}`,
  `The choice is saved in ${LOCAL_FILE} (gitignored); --shared writes ${SHARED_FILE} for the whole team.`,
].join('\n');

async function main() {
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage: USAGE,
    spec: { '--json': 'flag', '--use': 'string', '--model': 'string', '--shared': 'flag', '--test': 'flag' },
    defaults: {},
  });
  if (args.use) {
    await applyChoice(args.use, { cwd: process.cwd(), model: args.model, shared: args.shared });
    return 0;
  }
  if (args.test) return testEmbedding();
  const rows = await detectProviders();
  if (args.json) console.log(JSON.stringify(rows, null, 2));
  else {
    console.log('Embedding providers on this machine:');
    rows.forEach((row, index) => console.log(describeProvider(row, index)));
    console.log('\nPick one with --use <provider>. Nothing was changed.');
  }
  return 0;
}

if (isMainModule(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`[x] ${err.message}`);
      process.exit(1);
    },
  );
}
