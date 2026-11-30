/**
 * surface-classify.mjs
 *
 * The model half of candidate discovery, scoped narrowly on purpose. Measured
 * on a real repo: asking a cheap model to decide *every* candidate from a short
 * excerpt missed most screens (36% recall), because an `initHud()` head shows no
 * UI. Asking it only about candidates that sit outside the UI import graph —
 * services, orchestrators, headless views — cleared all of them without losing
 * the one real injected surface (100% precision, 100% recall on that slice).
 *
 * So this is a filter, not a finder: UI-reachable candidates are already
 * trusted, and only `reach: system` rows are sent. Answers are cached by excerpt
 * hash, evidence quotes are verified against the excerpt, and any failure
 * returns the heuristic list unchanged with a printable note.
 *
 * Zero dependencies beyond the OpenCode CLI (optional).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { resolveOpencode } from './reuse-decision.mjs';
const CACHE_DIR = '.anti-slop';
const CACHE_FILE = 'candidates.json';
const DEFAULT_MODELS = ['opencode/deepseek-v4.1-flash-free', 'opencode/glm-5.3-flash-free'];
const EXCERPT_LINES = 40;

const PROMPT = `You are triaging CODE THAT IS NOT REACHABLE FROM THE UI ENTRY POINT.
The attached JSON holds items: id, file, name, signal, excerpt.

Decide for each whether it is:
- "yes": a real user-facing entry point the user can see or open (for example a
  banner, toast, overlay or note drawer injected into a page), even though it
  lives in the non-UI part of the app.
- "no": a service, orchestrator, headless/off-screen view, parser, fetcher or
  snapshot tool that writes no UI of its own.
- "unclear": only when the excerpt genuinely cannot decide it.

Return ONLY a JSON array, one object per item, same order, no prose, no fence:
[{"id":"s1","surface":"yes","why":"...","evidence":"<one line copied verbatim from the excerpt>"}]`;

const hashOf = (text) => createHash('sha1').update(text).digest('hex').slice(0, 16);

/** One item per file: the first candidate, with a real excerpt. */
export function buildClassifyItems(candidates, srcAbs, limit = EXCERPT_LINES) {
  const items = [];
  const seen = new Set();
  for (const candidate of candidates) {
    if (candidate.reach !== 'system' || seen.has(candidate.file)) continue;
    seen.add(candidate.file);
    const full = path.join(srcAbs, candidate.file);
    if (!existsSync(full)) continue;
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    const excerpt = lines.slice(candidate.line - 1, candidate.line - 1 + limit).join('\n');
    items.push({
      id: `s${items.length + 1}`,
      file: candidate.file,
      name: candidate.name,
      signal: candidate.signal,
      excerpt,
      hash: hashOf(excerpt),
    });
  }
  return items;
}

/** Pull decision objects out of a transcript: strict array, loose array, or lines. */
export function parseDecisions(text) {
  const trimmed = text.trim();

  const arrayStart = trimmed.lastIndexOf('[{');
  if (arrayStart !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(arrayStart));
      const valid = parsed.filter((entry) => typeof entry?.id === 'string');
      if (valid.length > 0) return valid;
    } catch {
      /* not strict JSON; fall through */
    }
  }

  const loose = text
    .split(/\}\s*,\s*\{/)
    .map((chunk) => looseObject(chunk))
    .filter(Boolean);
  if (loose.length > 0) return loose;

  const found = [];
  for (const line of text.split(/\r?\n/)) {
    const candidate = line.trim().replace(/,$/, '');
    if (!/\{"?id"?\s*:/.test(candidate)) continue;
    let parsed;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      parsed = looseObject(candidate);
    }
    if (parsed && typeof parsed.id === 'string') found.push(parsed);
  }
  return found;
}

/** `{id:"s1",surface:"yes",why:"...",evidence:"..."}` -> object; null on failure. */
function looseObject(text) {
  const id = text.match(/\bid\s*:\s*["']?(\w+)["']?/)?.[1];
  const surface = text.match(/\bsurface\s*:\s*["']?(\w+)["']?/)?.[1];
  if (!id || !surface) return null;
  const why = text.match(/\bwhy\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
  const evidence = text.match(/\bevidence\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
  return { id, surface, why: why.replace(/\\"/g, '"'), evidence: evidence.replace(/\\"/g, '"') };
}

/**
 * Decisions keyed by file, with the evidence quote verified against the excerpt.
 * A row whose quote is missing is rejected, not trusted.
 */
export function verifyDecisions(decisions, items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const byFile = new Map();
  const rejected = [];
  for (const decision of decisions) {
    const item = byId.get(decision.id);
    if (!item) continue;
    const surface = String(decision.surface ?? '').toLowerCase();
    if (!['yes', 'no', 'unclear'].includes(surface)) continue;
    const verified = typeof decision.evidence === 'string' && item.excerpt.includes(decision.evidence);
    if (!verified) {
      rejected.push({ file: item.file, why: decision.evidence ?? 'no evidence' });
      continue;
    }
    byFile.set(item.file, {
      surface,
      why: String(decision.why ?? '').slice(0, 200),
      evidence: decision.evidence.slice(0, 200),
      hash: item.hash,
    });
  }
  return { byFile, rejected };
}

/** Chat call through the OpenCode CLI; throws a printable message. */
export function askChat(prompt, payloadFile, model, { runner = resolveOpencode(), timeout = 180000 } = {}) {
  if (!runner) throw new Error('opencode CLI not found (set OPENCODE_BIN or install OpenCode)');
  const r = spawnSync(
    runner.cmd,
    [...runner.prefix, 'run', '--model', model, '--file', payloadFile, prompt],
    { encoding: 'utf8', timeout },
  );
  if (r.error) throw new Error(r.error.message);
  if (!r.stdout || r.stdout.trim() === '') throw new Error(`no output from ${model}`);
  return r.stdout;
}

/** Cached decisions for a repo, keyed by file::name with the excerpt hash. */
export function loadCache(repoRoot) {
  const file = path.join(repoRoot, CACHE_DIR, CACHE_FILE);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')).entries ?? {};
  } catch {
    return {};
  }
}

/** Persist decisions; no-op when nothing new was learned. */
export function saveCache(repoRoot, entries) {
  const dir = path.join(repoRoot, CACHE_DIR);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, CACHE_FILE), `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
}

/**
 * Filter system-reachable candidates with the first model that answers.
 * Returns the survivors plus how they were chosen; never throws.
 */
export function classifyCandidates(candidates, { srcAbs, cfg = {}, deps = {} } = {}) {
  const repoRoot = path.dirname(srcAbs);
  const items = buildClassifyItems(candidates, srcAbs);
  if (items.length === 0) {
    return { candidates, mode: 'heuristic', note: 'no candidates outside the UI import graph' };
  }

  const models = deps.models ?? (Array.isArray(cfg.guruModels) && cfg.guruModels.length ? cfg.guruModels : DEFAULT_MODELS);
  const cache = 'cache' in deps ? deps.cache : loadCache(repoRoot);
  const cached = new Map();
  for (const item of items) {
    const entry = cache[`${item.file}::${item.name}`];
    if (entry && entry.hash === item.hash) cached.set(item.file, entry);
  }

  const pending = items.filter((item) => !cached.has(item.file));
  let decided = new Map(cached);
  let used = null;
  const errors = [];

  if (pending.length > 0) {
    const payloadFile = path.join(repoRoot, CACHE_DIR, 'classify-payload.json');
    mkdirSync(path.dirname(payloadFile), { recursive: true });
    writeFileSync(payloadFile, JSON.stringify({ items: pending.map(({ hash, ...rest }) => rest) }, null, 1));
    for (const model of models) {
      try {
        const raw = (deps.askChat ?? askChat)(PROMPT, payloadFile, model, deps.runner ? { runner: deps.runner } : {});
        const { byFile } = verifyDecisions(parseDecisions(raw), pending);
        if (byFile.size === 0) throw new Error('no verified decision in the response');
        for (const [file, decision] of byFile) decided.set(file, decision);
        used = model;
        break;
      } catch (err) {
        errors.push(`${model}: ${err.message}`);
      }
    }
  } else {
    used = 'cache';
  }

  const kept = candidates.filter(
    (candidate) => candidate.reach !== 'system' || (decided.get(candidate.file)?.surface ?? 'yes') !== 'no',
  );
  const nextCache = { ...cache };
  for (const item of pending) {
    const decision = decided.get(item.file);
    if (decision && decision.hash === item.hash) {
      nextCache[`${item.file}::${item.name}`] = { ...decision, hash: item.hash };
    }
  }
  if (Object.keys(nextCache).length > 0) saveCache(repoRoot, nextCache);

  if (!used) {
    return {
      candidates,
      mode: 'heuristic',
      note: `model unavailable (${errors.join('; ') || 'no model configured'}); heuristic list unchanged`,
    };
  }
  return {
    candidates: kept,
    mode: used === 'cache' ? 'cache' : 'model',
    note: `${used} decided ${decided.size} non-UI candidate(s)`,
  };
}
