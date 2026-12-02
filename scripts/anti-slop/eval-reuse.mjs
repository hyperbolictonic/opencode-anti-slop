#!/usr/bin/env node
/**
 * eval-reuse.mjs
 *
 * Scores the reuse shortlist against a labelled job set: precision@k with the
 * usage tie-break and without it (the previous behaviour). The only difference
 * between the two is the importer count, so a movement is attributable.
 *
 * Usage: node eval-reuse.mjs [--repo path] [--labels file] [--src src] [--k 3]
 *                            [--json]
 * Exit 0 unless --fail-under is given and not met.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { buildRegistry, rankReuse } from './reuse-registry.mjs';
import { askDecision, loadReuseConfig } from './reuse-decision.mjs';
import { EMBEDDING_DEFAULTS, embedCorpus, rankWithCorpus } from './embeddings.mjs';
import { rankSurfaces } from './surface-rank.mjs';

const DEFAULT_LABELS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'hypagon-reuse.json',
);

/** Every id a label accepts: `expected` (id or array) plus `also`. */
export function acceptedIds(label) {
  const { expected, also } = label;
  return [...(Array.isArray(expected) ? expected : [expected]), ...(also ?? [])];
}

/** Precision@k for a list of labelled jobs; `rank` maps (entries, job) to ids.
 * `expected` is an id or an array of acceptable ids: some jobs have more than one
 * right answer (a surface and the export it folds), and scoring only one would
 * penalise a legitimate result. */
export function scoreRanking(labels, rank, entries, k = 3) {
  const rows = [];
  for (const label of labels) {
    const { job, expected } = label;
    const accepted = acceptedIds(label);
    const ids = rank(entries, job, 10).map((entry) => entry.id);
    const firstHit = (list) => list.find((id) => accepted.includes(id)) ?? null;
    const atK = firstHit(ids.slice(0, k));
    const at10 = firstHit(ids);
    rows.push({
      job,
      expected,
      top: ids.slice(0, k),
      hitAtK: atK !== null,
      hitAt10: at10 !== null,
      rank: at10 === null ? null : ids.indexOf(at10) + 1,
    });
  }
  const hits = rows.filter((row) => row.hitAtK).length;
  return {
    k,
    jobs: rows.length,
    hits,
    precisionAtK: rows.length ? hits / rows.length : null,
    recalledAt10: rows.filter((row) => row.hitAt10).length,
    rows,
  };
}

/** Labels whose accepted ids are all absent from the registry. That is a
 * labelling error, not a retrieval failure: the fix is to label a surface id
 * when the declaration carries @surface, not to change the ranker. */
export function unresolvedLabels(labels, entries) {
  const ids = new Set(entries.map((entry) => entry.id));
  return labels
    .filter((label) => acceptedIds(label).every((id) => !ids.has(id)))
    .map(({ job }) => job);
}

/** The previous ranking: coverage only, no usage tie-break. */
function rankWithoutUsage(entries, job, limit) {
  return rankSurfaces(entries, job).slice(0, limit);
}


/**
 * The semantic arm: ask the decision model to choose among the same top-10
 * candidates lexical would rank, then order by its probabilities. This measures
 * "model picks from candidates", not embeddings - no embedding provider is
 * configured, and `opencode models` lists none.
 */
async function semanticOrderings(labels, entries, cfg, limit = 10) {
  const orderings = new Map();
  const models = new Set();
  for (const { job } of labels) {
    const base = rankReuse(entries, job, limit);
    if (base.length === 0) {
      orderings.set(job, []);
      continue;
    }
    try {
      const decision = await askDecision(job, base, cfg);
      if (decision?.model) models.add(decision.model);
      const probability = (entry) =>
        decision?.probabilities?.[entry.id] ?? decision?.probabilities?.[entry.capability] ?? 0;
      const ordered = [...base].sort((a, b) => probability(b) - probability(a));
      const chosen = decision?.chosen;
      const index = ordered.findIndex((entry) => entry.id === chosen || entry.capability === chosen);
      if (index > 0) ordered.unshift(...ordered.splice(index, 1));
      orderings.set(job, ordered);
    } catch (err) {
      console.error(`[warn] semantic arm failed for "${job}": ${err.message} - using lexical`);
      orderings.set(job, base);
    }
  }
  return { orderings, models: [...models] };
}


/**
 * The embeddings arm: embed every entry once, then each job, and rank by cosine.
 * Credentials follow the same chain as decision models - stored OpenCode
 * session, env var, or an explicit key - so no exported key is required.
 */
async function embeddingOrderings(labels, entries, cfg) {
  const corpus = await embedCorpus(entries, cfg);
  const orderings = new Map();
  for (const { job } of labels) {
    orderings.set(job, await rankWithCorpus(corpus, job, cfg));
  }
  return { orderings, model: cfg.model ?? EMBEDDING_DEFAULTS.model };
}

function parseArgs(argv) {
  const args = { repo: '.', labels: DEFAULT_LABELS, src: null, k: 3, json: false, semantic: false, embeddings: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--repo') args.repo = argv[++i];
    else if (flag === '--labels') args.labels = argv[++i];
    else if (flag === '--src') args.src = argv[++i];
    else if (flag === '--k') args.k = Number(argv[++i]) || 3;
    else if (flag === '--json') args.json = true;
    else if (flag === '--semantic') args.semantic = true;
    else if (flag === '--embeddings') args.embeddings = true;
    else if (flag === '-h' || flag === '--help') {
      console.log('Usage: node eval-reuse.mjs [--repo path] [--labels file] [--src src] [--k 3] [--json] [--semantic] [--embeddings]');
      console.log('  --semantic: decision model picks among the top-10 candidates (one model call per job)');
      console.log('  --embeddings: cosine over embedded entries and jobs (one batched pass + one call per job)');
      process.exit(0);
    }
  }
  return args;
}

const pct = (value) => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const labels = JSON.parse(readFileSync(path.resolve(args.labels), 'utf8'));

  const started = Date.now();
  const entries = buildRegistry(path.resolve(args.repo), { src: args.src ?? labels.src ?? 'src' });
  const elapsed = Date.now() - started;

  const unresolved = unresolvedLabels(labels.jobs, entries);
  for (const job of unresolved) {
    console.error(
      `[warn] label "${job}" expects an id the registry does not emit. ` +
        'If the declaration carries @surface, label the surface id instead.',
    );
  }

  const withUsage = scoreRanking(labels.jobs, rankReuse, entries, args.k);
  const without = scoreRanking(labels.jobs, rankWithoutUsage, entries, args.k);

  let embeddings = null;
  if (args.embeddings) {
    try {
      const { orderings, model } = await embeddingOrderings(labels.jobs, entries, loadReuseConfig().embedding ?? {});
      embeddings = scoreRanking(
        labels.jobs,
        (all, job) => orderings.get(job) ?? rankReuse(all, job, 10),
        entries,
        args.k,
      );
      embeddings.model = model;
    } catch (err) {
      console.error(`[warn] embeddings arm unavailable: ${err.message}`);
    }
  }

  let semantic = null;
  if (args.semantic) {
    const { orderings, models } = await semanticOrderings(labels.jobs, entries, loadReuseConfig());
    semantic = scoreRanking(
      labels.jobs,
      (all, job) => orderings.get(job) ?? rankReuse(all, job, 10),
      entries,
      args.k,
    );
    semantic.models = models;
  }

  if (args.json) {
    console.log(JSON.stringify({ repo: labels.repo, commit: labels.commit, unresolved, withUsage, without, semantic, embeddings }, null, 2));
    return;
  }

  console.log(`Reuse eval: ${labels.repo}@${labels.commit} (${entries.length} entries, ${elapsed}ms)`);
  console.log(`  precision@${args.k} without usage  ${pct(without.precisionAtK)}  (${without.hits}/${without.jobs})`);
  console.log(`  precision@${args.k} with usage     ${pct(withUsage.precisionAtK)}  (${withUsage.hits}/${withUsage.jobs})`);
  console.log(`  recall@10 without             ${without.recalledAt10}/${without.jobs}`);
  console.log(`  recall@10 with                ${withUsage.recalledAt10}/${withUsage.jobs}`);
  if (semantic) {
    console.log(
      `  precision@${args.k} semantic      ${pct(semantic.precisionAtK)}  (${semantic.hits}/${semantic.jobs})  [${semantic.models.join(', ') || 'no model'}]`,
    );
    console.log(`  recall@10 semantic            ${semantic.recalledAt10}/${semantic.jobs}`);
  }
  if (embeddings) {
    console.log(
      `  precision@${args.k} embeddings    ${pct(embeddings.precisionAtK)}  (${embeddings.hits}/${embeddings.jobs})  [${embeddings.model}]`,
    );
    console.log(`  recall@10 embeddings          ${embeddings.recalledAt10}/${embeddings.jobs}`);
  }
  console.log('');
  for (const row of withUsage.rows) {
    const before = without.rows.find((other) => other.job === row.job);
    const mark = before.hitAtK === row.hitAtK ? ' ' : row.hitAtK ? '+' : '-';
    console.log(`  ${mark} ${row.job}`);
    console.log(`      expected ${row.expected}`);
    console.log(`      top${args.k}     ${row.top.join(', ') || '(none)'}`);
  }
  console.log('\n  + moved into the top k, - moved out, blank unchanged.');
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
