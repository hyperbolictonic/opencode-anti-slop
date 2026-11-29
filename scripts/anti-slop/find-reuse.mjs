#!/usr/bin/env node
/**
 * find-reuse.mjs
 *
 * "Am I reinventing the wheel, and if so which wheel should I use?"
 * One registry over three sources - user-facing surfaces, shared exports and
 * installed dependencies - ranked by a plain-language job description.
 *
 * The lexical pass is always available and offline. `--semantic` adds a single
 * TypeSafe/System One request through the local OpenCode server (`opencode api`),
 * so there is no API key and no extra dependency; if that is unavailable the
 * lexical answer stands and the reason is printed.
 *
 * Advisory only: exit 0. The deterministic gates still decide what fails.
 *
 * Usage:
 *   node find-reuse.mjs "start a chat with an agent"
 *   node find-reuse.mjs --semantic "start a chat with an agent"
 *   node find-reuse.mjs --list [--kind surface|export|dependency]
 *   node find-reuse.mjs --json "export a PDF"
 * Config: anti-slop.config.json "reuse" section (src, candidates, model).
 */

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { walk, extractExports } from './lib.mjs';
import { loadConfig } from './config.mjs';
import { bootstrapGate } from './cli.mjs';
import { collectSurfaces, rankSurfaces } from './check-surfaces.mjs';

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts'];
const KIND_WEIGHT = { surface: 0, export: 1, dependency: 2 };
const DEFAULT_DECISION_MODELS = ['jev-1.13-free', 'jev-1.14'];
const DEFAULT_ENDPOINT = 'https://opencode.ai/inference/go/systemone/v1/systemone';
const DEFAULT_KEY_ENV = 'OPENCODE_API_KEY';

/**
 * Reuse config with the local override merged in. `anti-slop.local.json` is for
 * keys and machine-specific models only; it is deliberately NOT merged into the
 * gate sections, so a local file can never weaken a gate silently.
 */
export function loadReuseConfig(cwd = process.cwd()) {
  const base = loadConfig().reuse ?? {};
  const localFile = path.join(cwd, 'anti-slop.local.json');
  if (!existsSync(localFile)) return base;
  try {
    const local = JSON.parse(readFileSync(localFile, 'utf8')).reuse;
    if (local && typeof local === 'object' && !Array.isArray(local)) {
      return { ...base, ...local };
    }
  } catch (err) {
    console.error(`[warn] anti-slop.local.json ignored: ${err.message}`);
  }
  return base;
}

/** Every registry entry: surfaces, documented exports and installed dependencies. */
export function buildRegistry(root, cfg = {}) {
  const entries = [];
  const srcDir = path.resolve(root, cfg.src ?? 'src');

  if (existsSync(srcDir)) {
    const { surfaces } = collectSurfaces(srcDir);
    const surfaceSites = new Set();
    for (const surface of surfaces) {
      surfaceSites.add(`${surface.file}:${surface.line}`);
      entries.push({
        kind: 'surface',
        id: `surface:${surface.capability}`,
        capability: surface.capability,
        name: surface.name,
        summary: surface.summary,
        file: surface.file,
        line: surface.line,
      });
    }

    for (const file of walk(srcDir, srcDir, { extensions: EXTENSIONS })) {
      const source = readFileSync(file.full, 'utf8');
      for (const exp of extractExports(source)) {
        if (!exp.desc || exp.kind === 'type' || exp.kind === 'default') continue;
        const line = source.slice(0, exp.index).split('\n').length;
        // A declared surface is its own entry; do not list the same component
        // twice and split the model's probability between two identical options.
        if (surfaceSites.has(`${file.rel}:${line}`)) continue;
        entries.push({
          kind: 'export',
          id: `export:${file.rel}#${exp.name}`,
          capability: exp.name,
          name: exp.name,
          summary: exp.desc,
          file: file.rel,
          line,
        });
      }
    }
  }

  const pkgFile = path.resolve(root, 'package.json');
  if (existsSync(pkgFile)) {
    let pkg = {};
    try {
      pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
    } catch {
      pkg = {};
    }
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    for (const name of Object.keys(deps)) {
      entries.push({
        kind: 'dependency',
        id: `dependency:${name}`,
        capability: name.replace(/^@[^/]+\//, ''),
        name,
        summary: dependencySummary(root, name),
        file: 'package.json',
      });
    }
  }

  return entries.sort((a, b) => KIND_WEIGHT[a.kind] - KIND_WEIGHT[b.kind] || a.id.localeCompare(b.id));
}

/** The installed package's own description, when node_modules is present. */
function dependencySummary(root, name) {
  const file = path.resolve(root, 'node_modules', name, 'package.json');
  if (!existsSync(file)) return `installed package ${name}`;
  try {
    return JSON.parse(readFileSync(file, 'utf8')).description || `installed package ${name}`;
  } catch {
    return `installed package ${name}`;
  }
}

/** Rank entries lexically; reuses the surface ranker so both stay in step. */
export function rankReuse(entries, job, limit = 10) {
  return rankSurfaces(entries, job).slice(0, limit);
}

/**
 * Candidates for the semantic pass. Every surface is included (lexically ranked
 * first, then the rest) because a zero-overlap paraphrase must still be visible
 * to the model; exports and dependencies fill the remaining slots.
 */
export function shortlist(entries, job, limit = 12, maxSurfaces = 40) {
  const ranked = rankSurfaces(entries, job);
  const rankedIds = new Set(ranked.map((e) => e.id));
  const surfaces = [
    ...ranked.filter((e) => e.kind === 'surface'),
    ...entries.filter((e) => e.kind === 'surface' && !rankedIds.has(e.id)),
  ].slice(0, maxSurfaces);
  const others = ranked.filter((e) => e.kind !== 'surface').slice(0, limit);
  return [...surfaces, ...others];
}

/** Resolve a runnable `opencode` (Node cannot spawn the Windows .cmd shims). */
export function resolveOpencode() {
  const probe = (cmd, prefix = []) => {
    const r = spawnSync(cmd, [...prefix, '--version'], { encoding: 'utf8', timeout: 15000 });
    return !r.error && r.status === 0 ? { cmd, prefix } : null;
  };
  if (process.env.OPENCODE_BIN) {
    const hit = probe(process.env.OPENCODE_BIN);
    if (hit) return hit;
  }
  if (process.platform === 'win32') {
    const where = spawnSync('where.exe', ['opencode.cmd'], { encoding: 'utf8' });
    for (const shim of (where.stdout ?? '').split(/\r?\n/).filter(Boolean)) {
      let text;
      try {
        text = readFileSync(shim, 'utf8');
      } catch {
        continue;
      }
      const target = text.match(/"([^"]+\.(?:exe|js|mjs|cjs))"/i)?.[1];
      if (!target) continue;
      // pnpm/npm shims point at a path relative to the shim: `%~dp0\..\...`.
      const resolved = target.replace(/%~dp0/gi, `${path.dirname(shim)}${path.sep}`);
      const hit = /\.exe$/i.test(resolved) ? probe(resolved) : probe(process.execPath, [resolved]);
      if (hit) return hit;
    }
  }
  return probe('opencode');
}

/** One System One choice over the candidates, plus an explicit "none". */
export function buildDecisionBody(job, candidates, model) {
  return {
    model: { providerID: 'opencode', id: model },
    input: [
      { type: 'json', value: { job } },
      {
        type: 'text',
        text:
          'A developer is deciding whether to add a new user-facing surface, helper or dependency, or reuse an existing one. ' +
          'Judge the user job a person is trying to do, not the implementation or the words used. ' +
          'Prefer a surface when the job opens a screen, dialog, pane or sheet; choose an export only when no surface does the job.',
      },
    ],
    questions: [
      {
        type: 'choice',
        name: 'match',
        instructions: 'Which existing entry already does this user-facing job?',
        choices: [
          ...candidates.map((entry) => ({
            value: entry.id,
            description: `${entry.kind} ${entry.name}: ${entry.summary}`,
          })),
          {
            value: 'none_of_these',
            description: 'None of the listed entries does this job; it is genuinely new.',
          },
        ],
      },
    ],
  };
}

/** Direct System One request (TypeSafe shape) for keys outside OpenCode Go. */
export function buildHttpBody(job, candidates, model) {
  const criteria = {};
  for (const entry of candidates) {
    criteria[entry.id] = `${entry.kind} ${entry.name}: ${entry.summary}`;
  }
  criteria.none_of_these = 'None of the listed entries does this job; it is genuinely new.';
  return {
    model,
    state: {
      job,
      context:
        'A developer is deciding whether to add a new user-facing surface, helper or dependency, or reuse an existing one. ' +
        'Judge the user job a person is trying to do, not the implementation or the words used. ' +
        'Prefer a surface when the job opens a screen, dialog, pane or sheet; choose an export only when no surface does the job.',
    },
    questions: {
      match: {
        type: 'choice',
        instructions: 'Which existing entry already does this user-facing job?',
        criteria,
      },
    },
  };
}

/** Ask the local OpenCode server; throws with a message safe to print. */
export function askOpencode(body, { runner = resolveOpencode(), timeout = 30000 } = {}) {
  if (!runner) throw new Error('opencode CLI not found (set OPENCODE_BIN or install OpenCode)');
  const args = [
    ...runner.prefix,
    'api',
    '-d',
    JSON.stringify(body),
    'post',
    '/api/experimental/generate/decisions',
  ];
  const r = spawnSync(runner.cmd, args, { encoding: 'utf8', timeout });
  if (r.error) throw new Error(r.error.message);
  if (r.status !== 0) {
    const out = (r.stdout || r.stderr || '').trim();
    throw new Error(out.startsWith('{') ? JSON.parse(out).message ?? out.slice(0, 200) : out.slice(0, 200));
  }
  return JSON.parse(r.stdout).data;
}

/** Normalise either response shape into { model, chosen, probability, probabilities }. */
export function parseDecision(data) {
  const answers = Array.isArray(data.answers)
    ? data.answers
    : Object.entries(data.answers ?? {}).map(([name, answer]) => ({ name, ...answer }));
  const answer = answers.find((a) => a.name === 'match');
  if (!answer || answer.type !== 'choice') throw new Error('unexpected decision response');
  const probabilities = Array.isArray(answer.probabilities)
    ? Object.fromEntries(answer.probabilities.map((p) => [p.value, p.probability]))
    : answer.probabilities ?? {};
  return {
    model: data.model ?? data.native?.opencode?.model ?? null,
    chosen: answer.choice,
    probability: probabilities[answer.choice] ?? answer.confidence ?? 0,
    probabilities,
    cost: data.cost ?? 0,
  };
}

/** Direct HTTP call to a System One endpoint (OpenCode Go or TypeSafe). */
export async function askHttp(body, { endpoint, key, timeout = 30000 } = {}) {
  if (!endpoint) throw new Error('no decision endpoint configured');
  if (!key) throw new Error('no decision API key configured');
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed.detail ?? parsed.message ?? text;
    } catch {
      /* keep the raw text */
    }
    throw new Error(`HTTP ${res.status}: ${String(detail).slice(0, 160)}`);
  }
  return JSON.parse(text);
}

/**
 * Try each configured decision model in order, free first, falling through on
 * model-unavailable, rate limit or transport errors. CLI first, then the direct
 * endpoint when a key exists.
 */
export async function askDecision(job, candidates, cfg = {}, deps = {}) {
  const models =
    deps.models ?? (Array.isArray(cfg.decisionModels) && cfg.decisionModels.length
      ? cfg.decisionModels
      : DEFAULT_DECISION_MODELS);
  const runner = 'runner' in deps ? deps.runner : resolveOpencode();
  const key = 'key' in deps ? deps.key : readKey(cfg);
  const cli = deps.cli ?? askOpencode;
  const http = deps.http ?? askHttp;
  const endpoint = cfg.endpoint ?? DEFAULT_ENDPOINT;
  const errors = [];

  for (const model of models) {
    if (runner) {
      try {
        return parseDecision(await cli(buildDecisionBody(job, candidates, model), { runner }));
      } catch (err) {
        errors.push(`${model} via cli: ${err.message}`);
      }
    }
    if (key) {
      try {
        return parseDecision(await http(buildHttpBody(job, candidates, model), { endpoint, key }));
      } catch (err) {
        errors.push(`${model} via http: ${err.message}`);
      }
    }
  }

  throw new Error(errors.length ? errors.join(' | ') : 'no decision provider configured (no opencode CLI, no key)');
}

/** The direct key from the environment or the local override, never printed. */
export function readKey(cfg = {}) {
  const envName = cfg.apiKeyEnv ?? DEFAULT_KEY_ENV;
  return process.env[envName] || cfg.apiKey || '';
}

/** Map a decision onto advice; thresholds are deliberately conservative. */
export function advise(decision, candidates) {
  const chosen = decision?.chosen;
  if (!chosen || chosen === 'none_of_these') {
    return { verdict: 'new', reason: 'no listed entry does this job' };
  }
  const entry = candidates.find((c) => c.id === chosen);
  if (!entry) return { verdict: 'new', reason: `model chose unknown entry ${chosen}` };
  if (decision.probability >= 0.7) {
    return { verdict: 'reuse', entry, probability: decision.probability };
  }
  if (decision.probability >= 0.35) {
    return { verdict: 'ambiguous', entry, probability: decision.probability };
  }
  return { verdict: 'new', entry, probability: decision.probability };
}

/** One short line describing where an entry lives. */
function location(entry) {
  return entry.file ? `${entry.file}${entry.line ? `:${entry.line}` : ''}` : '-';
}

/** Human-readable result for one job. */
function printResult(job, shown, decision, mode, adviceCandidates = shown) {
  console.log(`Reuse check for "${job}" (${mode})`);
  if (shown.length === 0) {
    console.log('\n  Nothing in the registry resembles that job. That is the signal it is new.');
  } else {
    console.log('');
    for (const entry of shown) {
      const p = decision?.probabilities?.[entry.id];
      const prob = p === undefined ? '' : ` p=${p.toFixed(2)}`;
      console.log(`  ${entry.kind.padEnd(10)} ${entry.id}${prob}`);
      console.log(`             ${entry.summary}`);
      console.log(`             ${location(entry)}`);
    }
  }
  if (!decision) return;
  if (decision.chosen === 'none_of_these') {
    console.log('\n  decision: looks new — none of these does the job.');
    return;
  }
  const recommendation = advise(decision, adviceCandidates);
  if (recommendation.verdict === 'reuse') {
    console.log(
      `\n  decision: reuse ${recommendation.entry.name} (${(recommendation.probability * 100).toFixed(0)}%) at ${location(recommendation.entry)}.`,
    );
  } else if (recommendation.verdict === 'ambiguous') {
    console.log(
      `\n  decision: ambiguous — ${recommendation.entry.name} at ${location(recommendation.entry)} is the closest, but not clearly the same job. Inspect it before creating anything.`,
    );
  } else {
    console.log('\n  decision: looks new — the closest match is not the same job.');
  }
}

async function main() {
  const cfg = loadReuseConfig();
  const { args, positionals } = bootstrapGate(process.argv.slice(2), {
    usage:
      'Usage: node find-reuse.mjs "<job>" [--semantic] [--json] [--kind surface|export|dependency]\n' +
      '       node find-reuse.mjs --list [--kind ...]\n' +
      'Config: anti-slop.config.json "reuse" (decisionModels, endpoint, apiKeyEnv) and\n' +
      '        anti-slop.local.json for keys (gitignored); env beats local config.\n' +
      'Ranks surfaces, shared exports and installed dependencies against a plain-language job.\n' +
      '--semantic is EXPERIMENTAL: it tries decisionModels in order (free first, e.g.\n' +
      'jev-1.13-free -> jev-1.14), via the local opencode CLI, then the direct endpoint\n' +
      'when a key is configured. Any failure falls back to the lexical answer. Advisory only: exit 0.',
    spec: {
      '--semantic': 'flag',
      '--json': 'flag',
      '--list': 'flag',
      '--kind': 'string',
      '--src': 'string',
      '--candidates': 'number',
      '--model': 'string',
    },
    defaults: {
      src: cfg.src ?? 'src',
      candidates: Number(cfg.candidates ?? 12),
      model: '',
    },
  });

  const job = positionals.join(' ').trim();
  if (!job && !args.list) {
    console.error('Give a job description, e.g. node find-reuse.mjs "start a chat with an agent"');
    process.exit(1);
  }

  const registry = buildRegistry(process.cwd(), { src: args.src });
  const filtered = args.kind ? registry.filter((e) => e.kind === args.kind) : registry;

  if (args.list) {
    for (const entry of filtered) {
      console.log(`${entry.kind}\t${entry.id}\t${entry.summary}`);
    }
    console.log(`(${filtered.length} entries${args.kind ? ` of kind ${args.kind}` : ''})`);
    process.exit(0);
  }

  const ranked = rankReuse(filtered, job, args.candidates);
  const semanticCandidates = args.semantic ? shortlist(filtered, job, args.candidates) : ranked;
  let decision = null;
  let mode = 'lexical';

  if (args.semantic && semanticCandidates.length > 0) {
    if (cfg.apiKey) {
      console.error('[warn] reuse.apiKey is in anti-slop.config.json; move it to anti-slop.local.json or an env var.');
    }
    const models = args.model ? [args.model] : undefined;
    try {
      decision = await askDecision(job, semanticCandidates, cfg, { models });
      mode = `semantic: ${decision.model ?? models?.[0] ?? 'decision model'}`;
    } catch (err) {
      mode = 'lexical (semantic unavailable)';
      console.error(`[note] semantic pass skipped: ${err.message}`);
    }
  }

  // Show what the model saw, ordered by its own probabilities when it answered.
  const shown = decision
    ? Object.entries(decision.probabilities)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id]) => semanticCandidates.find((entry) => entry.id === id))
        .filter(Boolean)
    : ranked;

  if (args.json) {
    const advice = advise(decision, semanticCandidates);
    console.log(JSON.stringify({ job, mode, candidates: shown, decision, advice }, null, 2));
    process.exit(0);
  }

  printResult(job, shown, decision, mode, semanticCandidates);
  process.exit(0);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
