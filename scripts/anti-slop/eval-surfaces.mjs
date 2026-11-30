#!/usr/bin/env node
/**
 * eval-surfaces.mjs
 *
 * Scores surface candidate discovery against a reviewed label set, so an
 * accuracy claim is a number instead of an impression. Labels are file-level:
 * a surface owns a screen; a helper that only wires one is not a surface.
 *
 * Precision counts only files the labels actually classify, so an unlabelled
 * file is reported as `unlabelled` rather than silently counted right or wrong.
 * Recall is over the reviewed surface list. Every run prints the timings.
 *
 * Usage: node eval-surfaces.mjs [--repo path] [--labels file] [--src src]
 *                               [--json] [--fail-under precision=70,recall=90]
 * Exit 0 unless --fail-under is given and not met.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { collectCandidates } from './surface-candidates.mjs';
import { classifyCandidates } from './surface-classify.mjs';
import { loadReuseConfig } from './reuse-decision.mjs';

const DEFAULT_LABELS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'hypagon-surfaces.json',
);

/** Score a candidate list against labels; pure, so it is unit-testable. */
export function scoreCandidates(candidates, labels) {
  const shown = [...new Set(candidates.map((entry) => entry.file))].sort();
  const shownSet = new Set(shown);
  const truth = new Set((labels.surfaces ?? []).map((entry) => entry.file));
  const known = new Set((labels.nonSurfaces ?? []).map((entry) => entry.file));
  const tp = shown.filter((file) => truth.has(file));
  const fp = shown.filter((file) => known.has(file));
  const unlabelled = shown.filter((file) => !truth.has(file) && !known.has(file));
  const fn = [...truth].filter((file) => !shownSet.has(file)).sort();
  const classified = tp.length + fp.length;
  return {
    shown,
    tp,
    fp,
    unlabelled,
    fn,
    labelled: truth.size,
    rows: candidates.length,
    precision: classified === 0 ? null : tp.length / classified,
    recall: truth.size === 0 ? null : tp.length / truth.size,
  };
}

function parseArgs(argv) {
  const args = { repo: '.', labels: DEFAULT_LABELS, src: null, json: false, classify: false, failUnder: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--repo') args.repo = argv[++i];
    else if (flag === '--labels') args.labels = argv[++i];
    else if (flag === '--src') args.src = argv[++i];
    else if (flag === '--json') args.json = true;
    else if (flag === '--classify') args.classify = true;
    else if (flag === '--fail-under') {
      for (const pair of String(argv[++i] ?? '').split(',')) {
        const [metric, value] = pair.split('=');
        if (metric && value !== undefined) args.failUnder.push({ metric, value: Number(value) });
      }
    } else if (flag === '-h' || flag === '--help') {
      console.log(
        'Usage: node eval-surfaces.mjs [--repo path] [--labels file] [--src src]\n' +
          '                               [--json] [--fail-under precision=70,recall=90]',
      );
      process.exit(0);
    }
  }
  return args;
}

const pct = (value) => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`);

function main() {
  const args = parseArgs(process.argv.slice(2));
  const labels = JSON.parse(readFileSync(path.resolve(args.labels), 'utf8'));
  const srcAbs = path.resolve(args.repo, args.src ?? labels.src ?? 'src');

  const started = Date.now();
  const collected = collectCandidates(srcAbs);
  const elapsed = Date.now() - started;
  let candidates = collected.candidates;
  let classifyNote = null;
  if (args.classify) {
    const modeled = classifyCandidates(candidates, { srcAbs, cfg: loadReuseConfig() });
    candidates = modeled.candidates;
    classifyNote = `${modeled.mode}: ${modeled.note}`;
  }
  const elapsedTotal = Date.now() - started;
  const score = scoreCandidates(candidates, labels);

  const result = {
    repo: labels.repo,
    commit: labels.commit,
    scanned: collected.scanned,
    rows: score.rows,
    files: score.shown.length,
    labelled: score.labelled,
    tp: score.tp.length,
    fp: score.fp.length,
    unlabelled: score.unlabelled.length,
    missed: score.fn.length,
    precision: score.precision,
    recall: score.recall,
    classify: classifyNote,
    ms: elapsedTotal,
  };

  if (args.json) {
    console.log(
      JSON.stringify(
        { ...result, missedFiles: score.fn, unlabelledFiles: score.unlabelled, collectMs: elapsed },
        null,
        2,
      ),
    );
  } else {
    console.log(`Eval: ${labels.repo}@${labels.commit} (${path.relative(process.cwd(), srcAbs) || '.'})`);
    console.log(`  files scanned     ${collected.scanned}`);
    console.log(`  candidates        ${score.rows} rows / ${score.shown.length} files`);
    console.log(`  labelled surfaces ${score.labelled}`);
    console.log(`  true positive     ${score.tp.length}`);
    console.log(`  false positive    ${score.fp.length}`);
    console.log(`  unlabelled        ${score.unlabelled.length}`);
    console.log(`  missed            ${score.fn.length}`);
    console.log(`  precision         ${pct(score.precision)}  (files, labelled only)`);
    console.log(`  recall            ${pct(score.recall)}`);
    console.log(`  runtime           ${elapsedTotal}ms (collect ${elapsed}ms)`);
    if (classifyNote) console.log(`  classify          ${classifyNote}`);
    if (score.fn.length > 0) console.log(`\n  missed files:\n${score.fn.map((f) => `    ${f}`).join('\n')}`);
    if (score.unlabelled.length > 0) {
      console.log(`\n  unlabelled files:\n${score.unlabelled.map((f) => `    ${f}`).join('\n')}`);
    }
  }

  for (const { metric, value } of args.failUnder) {
    const actual = result[metric];
    if (actual === undefined || actual === null) continue;
    const asPercent = metric === 'precision' || metric === 'recall' ? actual * 100 : actual;
    if (asPercent < value) {
      console.error(`[x] ${metric} ${asPercent.toFixed(1)} < ${value}`);
      process.exit(1);
    }
  }
  process.exit(0);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
