#!/usr/bin/env node
/**
 * setup-decision.mjs — find who can judge reuse candidates on this machine, and
 * record the one a person picks.
 *
 * The companion of setup-embeddings.mjs, with the same rules: the choice is
 * saved in the gitignored anti-slop.local.json, nothing is picked for anyone, no
 * key is printed, and looking sends nothing off the machine.
 *
 * Usage: node scripts/anti-slop/setup-decision.mjs [--json]
 *        node scripts/anti-slop/setup-decision.mjs --use <provider> [--model <id>] [--shared]
 *        node scripts/anti-slop/setup-decision.mjs --test
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { CLAUDE_PROVIDERS, claudeModel, resolveClaude } from './claude-decision.mjs';
import { gateArgs } from './cli.mjs';
import { opencodeSessionKey } from './embeddings.mjs';
import { askReuse, loadReuseConfig } from './reuse-decision.mjs';
import { isMainModule } from './rule-config.mjs';
import { askAtTerminal, describeProvider, readReuse, saveReuseChoice } from './setup-embeddings.mjs';

const PROVIDERS = ['opencode', ...Object.keys(CLAUDE_PROVIDERS)];

/** What `claude auth status` reports, or null when Claude Code is missing or cannot say. */
function claudeSignIn() {
  const runner = resolveClaude();
  if (!runner) return null;
  const r = spawnSync(runner.cmd, [...runner.prefix, 'auth', 'status', '--json'], { encoding: 'utf8', timeout: 15000 });
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

function claudeCodeRow(row, status, env) {
  if (!status?.loggedIn) return { ...row, found: 'not installed or not signed in: claude auth login' };
  // With -p, Claude Code always prefers a key in the environment to the sign-in.
  const billed = env.ANTHROPIC_API_KEY ? 'billed to ANTHROPIC_API_KEY, which Claude Code uses before your sign-in' : 'uses your Claude Code sign-in';
  return { ...row, available: true, found: 'signed in', cost: billed };
}

/** Who can judge on this machine: one row per provider with `available`, `model` and why. Offer the rows; do not choose from them. */
export function detectDeciders({ env = process.env, session = opencodeSessionKey, claude = claudeSignIn } = {}) {
  return PROVIDERS.map((id) => {
    if (id === 'opencode') {
      const found = env.OPENCODE_API_KEY ? 'OPENCODE_API_KEY is set' : session() ? 'signed in' : null;
      return { id, label: 'OpenCode (JEV)', model: null, available: Boolean(found), found: found ?? 'not signed in', cost: 'free model first, then metered' };
    }
    const { label, model, keyEnv } = CLAUDE_PROVIDERS[id];
    const row = { id, label, model, available: false, cost: 'metered' };
    if (id === 'claude-code') return claudeCodeRow(row, claude(), env);
    return env[keyEnv] ? { ...row, available: true, found: `${keyEnv} is set` } : { ...row, found: `no ${keyEnv}` };
  });
}

/** The `reuse.decision` section for a choice. */
export function decisionSection(provider, model) {
  if (!PROVIDERS.includes(provider)) throw new Error(`unknown provider "${provider}": use ${PROVIDERS.join(', ')}`);
  if (model && provider === 'opencode') throw new Error('OpenCode models are set in reuse.decisionModels, not with --model');
  return { provider, ...(model ? { model } : {}) };
}

/** True for a provider name `--decisions` accepts. */
export function isDecisionChoice(value) {
  return PROVIDERS.includes(value);
}

/** Save a choice and say how to prove it. */
function applyDecision(id, { cwd = process.cwd(), model, shared = false } = {}) {
  const decision = decisionSection(id, model);
  const file = saveReuseChoice('decision', decision, { cwd, shared });
  console.log(`[ok] decisions: ${id}, ${id === 'opencode' ? 'reuse.decisionModels' : claudeModel({ decision })} (${path.basename(file)})`);
  console.log('     Prove it with: node scripts/anti-slop/setup-decision.mjs --test');
}

const DECISION_INTRO = 'Who should judge whether a reuse match is the same job? Suggested: Claude Haiku. It is sent short code excerpts of the candidates.';

/** The rows the installer offers, Claude's before OpenCode's. */
function claudeFirst() {
  return detectDeciders().sort((a, b) => (a.id === 'opencode') - (b.id === 'opencode'));
}

/** The installer's step: an explicit choice is applied; otherwise it asks once, at a terminal. Nothing is chosen from what it finds. */
export async function offerDecision({ target, choice = null }) {
  let id = choice;
  if (!id && !readReuse(target).decision) id = await askAtTerminal(claudeFirst, DECISION_INTRO);
  if (id) applyDecision(id, { cwd: target });
}

/** One real decision with an obvious answer, so "configured" is not mistaken for "working". */
async function testDecision() {
  const candidates = [
    { id: 'a', kind: 'export', name: 'useEscapeKey', summary: 'Call a handler when the user presses Escape.' },
    { id: 'b', kind: 'export', name: 'formatDate', summary: 'Format a date in the user locale.' },
  ];
  const decision = await askReuse('close a dialog when escape is pressed', candidates, loadReuseConfig());
  const right = decision.chosen === 'a';
  console.log(`${right ? '[ok]' : '[x]'} ${decision.model ?? 'the decision model'} answered${right ? '' : `, but chose ${decision.chosen}`}.`);
  return right ? 0 : 1;
}

const USAGE = [
  'Usage: node setup-decision.mjs [--json]                      who can judge on this machine',
  '       node setup-decision.mjs --use <provider> [--model <id>] [--shared]',
  '       node setup-decision.mjs --test                        one real decision with the saved choice',
  `Providers: ${PROVIDERS.join(', ')}`,
  'The choice is saved in anti-slop.local.json (gitignored); --shared writes anti-slop.config.json for the whole team.',
].join('\n');

async function main() {
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage: USAGE,
    spec: { '--json': 'flag', '--use': 'string', '--model': 'string', '--shared': 'flag', '--test': 'flag' },
    defaults: {},
  });
  if (args.test) return testDecision();
  if (args.use) {
    applyDecision(args.use, { model: args.model, shared: args.shared });
    return 0;
  }
  const rows = detectDeciders();
  if (args.json) console.log(JSON.stringify(rows, null, 2));
  else {
    console.log('Who can judge reuse candidates on this machine:');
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
