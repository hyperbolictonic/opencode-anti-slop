/**
 * install-agents.mjs — the optional reviewers, split out of install.mjs.
 *
 * Two things live here because they change together and install.mjs sits at its
 * size budget: the install-time questions (a standard reviewer, and the on-call
 * expensive one) and which agent files that answer installs.
 *
 * Zero dependencies. Never imports install.mjs; the caller owns the file writes.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { hashOf, writeManifest } from './install-kit-files.mjs';

/** The on-call reviewer's file name. Never installed unless asked for. */
export const GOAT_AGENT = 'goat-code-reviewer.md';

/**
 * Ask the install-time questions. Terminal only: CI and piped runs never block,
 * and every default is the safe one — standard reviewer on, expensive one off.
 *
 * Returns `{ wantReviewer, chosenModel, goatModel }`. `goatModel` is null when
 * the reviewer was not wanted and `'inherit'` when it was wanted with no model
 * named.
 */
export async function chooseReviewers({
  reviewModel = null,
  goatModel = null,
  dryRun = false,
  flags = new Set(),
} = {}) {
  let wantReviewer = !flags.has('--no-reviewer');
  let chosenModel = reviewModel;
  let goat = goatModel;

  const canPrompt = !dryRun && process.stdin.isTTY && process.stdout.isTTY;
  const nothingToAsk = flags.has('--no-reviewer') && goat;
  if (!canPrompt || nothingToAsk) return { wantReviewer, chosenModel, goatModel: goat };

  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!flags.has('--no-reviewer')) {
      const enable = (await rl.question(
        'Install the optional independent code reviewer? Tokens are spent only when it runs. [Y/n] ',
      )).trim().toLowerCase();
      if (enable === 'n' || enable === 'no') wantReviewer = false;
      if (wantReviewer && !chosenModel) {
        const answer = (await rl.question(
          'Reviewer model (provider/model, Enter = inherit from the session): ',
        )).trim();
        if (answer) chosenModel = answer;
      }
    }
    // Strictly opt-in: an expensive reviewer nobody asked for is a bill.
    if (!goat && !flags.has('--no-goat-reviewer')) {
      const answer = (await rl.question(
        'Add an on-call expensive reviewer for one-off release/security reviews? [y/N] ',
      )).trim().toLowerCase();
      if (answer === 'y' || answer === 'yes') {
        const model = (await rl.question(
          'On-call reviewer model (provider/model, Enter = inherit from the session): ',
        )).trim();
        goat = model || 'inherit';
      }
    }
  } finally {
    rl.close();
  }
  return { wantReviewer, chosenModel, goatModel: goat };
}

/**
 * The agent files to install. Every agent ships with the standard reviewer; the
 * on-call one ships only when its model was chosen.
 */
export function agentFiles(agentsSrc, { wantReviewer, goatModel } = {}) {
  if (!existsSync(agentsSrc)) return [];
  const files = [];
  for (const entry of readdirSync(agentsSrc, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const isGoat = entry.name === GOAT_AGENT;
    if (isGoat ? !goatModel : !wantReviewer) continue;
    files.push({
      label: `.opencode/agents/${entry.name}`,
      rel: `.opencode/agents/${entry.name}`,
      src: path.join(agentsSrc, entry.name),
    });
  }
  return files;
}

/** Agent source text with `model:` pinned in its frontmatter. */
export function modelText(text, model) {
  return /^model:/m.test(text)
    ? text.replace(/^model:.*$/m, `model: ${model}`)
    : text.replace(/^---\r?\n/, (match) => `${match}model: ${model}\n`);
}

/** Pin the chosen models in the installed OpenCode reviewers, and say how to invoke them. */
export function pinReviewers({ target, result, wantReviewer, chosenModel, goatModel }) {
  // A pinned reviewer model is a local choice, not a kit edit: record the hash of
  // the file as installed so the next upgrade does not report it as edited.
  const reviewerEntry = result.entries.find((entry) => entry.rel === '.opencode/agents/code-reviewer.md');
  const reviewerKept = reviewerEntry && (reviewerEntry.action === 'keep' || reviewerEntry.action === 'conflict');
  if (reviewerKept) {
    // The repo owns this file now; editing it here would undo the edit the
    // upgrade just protected. Say so instead.
    console.log('[note] code-reviewer.md kept your local edits; --review-model not applied — set "model:" yourself if needed.');
  } else if (wantReviewer && chosenModel) {
    const reviewerFile = path.join(target, '.opencode', 'agents', 'code-reviewer.md');
    if (existsSync(reviewerFile)) {
      const text = readFileSync(reviewerFile, 'utf8');
      const withModel = modelText(text, chosenModel);
      writeFileSync(reviewerFile, withModel);
      result.manifest.files['.opencode/agents/code-reviewer.md'] = hashOf(reviewerFile);
      writeManifest(target, result.manifest);
      console.log(`[ok] code-reviewer installed (model: ${chosenModel})`);
    }
  } else if (wantReviewer) {
    console.log('[ok] code-reviewer installed (model: inherited from the session)');
    console.log('    Invoke it deliberately with /review — it costs tokens only when used.');
  } else {
    console.log('[skip] optional code reviewer — review.enabled will be false in the starter config');
  }

  // The on-call reviewer: installed only when asked for, and pinned to the model
  // the user chose. It runs when invoked, never on a schedule.
  const goatEntry = result.entries.find((entry) => entry.rel === '.opencode/agents/goat-code-reviewer.md');
  if (goatModel && goatEntry) {
    const goatFile = path.join(target, '.opencode', 'agents', 'goat-code-reviewer.md');
    const kept = goatEntry.action === 'keep' || goatEntry.action === 'conflict';
    if (kept) {
      console.log('[note] goat-code-reviewer.md kept your local edits; the model was not changed.');
    } else if (goatModel !== 'inherit' && existsSync(goatFile)) {
      const text = readFileSync(goatFile, 'utf8');
      const withModel = modelText(text, goatModel);
      writeFileSync(goatFile, withModel);
      result.manifest.files['.opencode/agents/goat-code-reviewer.md'] = hashOf(goatFile);
      writeManifest(target, result.manifest);
      console.log(`[ok] goat-code-reviewer installed (model: ${goatModel}) - on call, costs tokens only when invoked.`);
    } else {
      console.log('[ok] goat-code-reviewer installed (model: inherited from the session) - on call.');
    }
    console.log('    Invoke it deliberately: @goat-code-reviewer review the diff against <base>.');
  }
}
