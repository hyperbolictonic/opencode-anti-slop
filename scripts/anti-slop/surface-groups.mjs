/**
 * surface-groups.mjs
 *
 * Proposes capability groupings: "these thirteen files are one settings dialog",
 * "these two are the same overlay cut in half". Discovery lists *files*; the gate
 * wants one surface per *capability*, and the mapping between them is the step a
 * human skips.
 *
 * Proposals only. Nothing here tags a file, and nothing here gates. A grouping is
 * accepted by a person, then expressed as the same `@surface` capability on each
 * file. Answers are cached by the candidate-set hash.
 *
 * Free models only by default; a paid one is opt-in through reuse.guruModels.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { askChat } from './surface-classify.mjs';

const CACHE_DIR = '.anti-slop';
const CACHE_FILE = 'groups.json';
const DEFAULT_MODELS = ['opencode/deepseek-v4.1-flash-free', 'opencode/glm-5.3-flash-free'];

const PROMPT = `You are grouping candidate UI entry points by the USER JOB they serve.
The attached JSON has items: id, file, name, purpose.

Group only items that are the SAME user-facing capability - the same screen, the
same dialog with tabs, or one overlay built from several injected scripts. A
settings dialog and its tabs are one group. Two different panels are not.

Return ONLY a JSON array of groups with two or more members:
[{"capability":"settings","ids":["g18","g25"],"why":"same dialog, different tabs"}]
Omit single-item capabilities. No prose, no code fence.`;

/** The "When to use" line above a declaration, or its first doc line. */
export function purposeAbove(lines, line) {
  let doc = '';
  for (let i = line - 2; i >= 0 && i > line - 12; i -= 1) {
    const text = lines[i].trim().replace(/^\/\*\*?\s*/, '').replace(/^\*\s?/, '').replace(/\s*\*\/$/, '');
    if (/when to use/i.test(text)) return text.slice(0, 160);
    if (!doc && text) doc = text;
  }
  return doc.slice(0, 160);
}

/** One item per candidate file, with a purpose line for the model. */
export function buildGroupItems(candidates, srcAbs) {
  const seen = new Set();
  const items = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.file)) continue;
    seen.add(candidate.file);
    const full = path.join(srcAbs, candidate.file);
    if (!existsSync(full)) continue;
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    items.push({
      id: `g${items.length + 1}`,
      file: candidate.file,
      name: candidate.name,
      purpose: purposeAbove(lines, candidate.line),
    });
  }
  return items;
}

/** Groups from a transcript: strict array, or per-line loose objects. */
export function parseGroups(text) {
  const trimmed = text.trim();
  const arrayStart = trimmed.lastIndexOf('[{');
  if (arrayStart !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(arrayStart));
      const valid = parsed.filter((entry) => Array.isArray(entry?.ids));
      if (valid.length > 0) return valid;
    } catch {
      /* fall through */
    }
  }
  const groups = [];
  for (const chunk of text.split(/\}\s*,\s*\{/)) {
    const capability = chunk.match(/\bcapability\s*:\s*["']([a-z0-9.-]+)["']/i)?.[1];
    const ids = [...chunk.matchAll(/["'](g\d+)["']/g)].map((m) => m[1]);
    if (capability && ids.length > 0) groups.push({ capability, ids, why: '' });
  }
  return groups;
}

/** Keep groups whose ids exist in the payload; drop duplicates and singletons. */
export function verifyGroups(groups, items) {
  const known = new Set(items.map((item) => item.id));
  const used = new Set();
  const kept = [];
  for (const group of groups) {
    const ids = [...new Set(group.ids)].filter((id) => known.has(id) && !used.has(id));
    if (ids.length < 2) continue;
    for (const id of ids) used.add(id);
    kept.push({ capability: String(group.capability ?? 'group'), ids, why: String(group.why ?? '') });
  }
  return kept;
}

/** Cached groups for a candidate set, keyed by its file list. */
export function loadGroupCache(repoRoot) {
  const file = path.join(repoRoot, CACHE_DIR, CACHE_FILE);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function saveGroupCache(repoRoot, key, groups) {
  const dir = path.join(repoRoot, CACHE_DIR);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, CACHE_FILE),
    `${JSON.stringify({ version: 1, key, groups }, null, 2)}\n`,
  );
}

/** Propose groupings; returns { groups, items, mode, note } and never throws. */
export function suggestGroups(candidates, { srcAbs, cfg = {}, deps = {} } = {}) {
  const repoRoot = path.dirname(srcAbs);
  const items = buildGroupItems(candidates, srcAbs);
  if (items.length < 2) {
    return { groups: [], items, mode: 'none', note: 'fewer than two candidates; nothing to group' };
  }
  const key = createHash('sha1').update(items.map((item) => item.file).join('\n')).digest('hex').slice(0, 16);
  const cache = 'cache' in deps ? deps.cache : loadGroupCache(repoRoot);
  if (cache && cache.key === key && Array.isArray(cache.groups)) {
    return { groups: cache.groups, items, mode: 'cache', note: 'cached grouping' };
  }

  const models =
    deps.models ?? (Array.isArray(cfg.guruModels) && cfg.guruModels.length ? cfg.guruModels : DEFAULT_MODELS);
  const payloadFile = path.join(repoRoot, CACHE_DIR, 'groups-payload.json');
  mkdirSync(path.dirname(payloadFile), { recursive: true });
  writeFileSync(payloadFile, JSON.stringify({ items }, null, 1));

  const errors = [];
  for (const model of models) {
    try {
      const raw = (deps.askChat ?? askChat)(PROMPT, payloadFile, model, deps.runner ? { runner: deps.runner } : {});
      const groups = verifyGroups(parseGroups(raw), items);
      if (groups.length === 0) throw new Error('no usable group in the response');
      saveGroupCache(repoRoot, key, groups);
      return { groups, items, mode: 'model', note: `${model} proposed ${groups.length} group(s)` };
    } catch (err) {
      errors.push(`${model}: ${err.message}`);
    }
  }
  return {
    groups: [],
    items,
    mode: 'none',
    note: `no grouping (${errors.join('; ') || 'no model configured'})`,
  };
}

/** Print the proposals, with the files each one covers. */
export function printGroups(result) {
  const { groups, items, note } = result;
  if (groups.length === 0) {
    console.log(`(no grouping proposed: ${note})`);
    return;
  }
  const byId = new Map(items.map((item) => [item.id, item]));
  console.log(`Suggested capabilities (proposals; the gate still reads @surface tags):\n`);
  for (const group of groups) {
    console.log(`  ${group.capability} — ${group.ids.length} files${group.why ? ` (${group.why})` : ''}`);
    for (const id of group.ids) console.log(`      ${byId.get(id)?.file ?? id}`);
  }
  console.log(
    '\nAgree with a group? Tag ONE entry point with `@surface <capability> - <summary>`\n' +
      'and the rest with `@primitive <reason>`: the gate allows one surface per capability,\n' +
      'so a group is folded into one entry point, never duplicated. Files not listed are\n' +
      'proposed as their own capability.',
  );
  console.log(`\n(${note})`);
}
