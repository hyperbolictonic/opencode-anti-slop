/**
 * install-target.mjs — which coding agents the kit is set up for, and OpenCode's
 * own config file. The choice is recorded in kit-version.json, so an upgrade
 * keeps it.
 *
 * Zero dependencies.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { DIGEST_INSTRUCTION } from './scripts/anti-slop/context-mode.mjs';

const TARGETS = { opencode: ['opencode'], claude: ['claude'], both: ['opencode', 'claude'] };

/** The names `--target` accepts. */
export const TARGET_NAMES = Object.keys(TARGETS);

/** What this repo already shows signs of using: the suggestion, never the decision. */
function suggestedTarget(target) {
  const has = (...names) => names.some((name) => existsSync(path.join(target, name)));
  const opencode = has('opencode.json', 'opencode.jsonc', '.opencode');
  const claude = has('.claude', 'CLAUDE.md');
  if (claude) return opencode ? 'both' : 'claude';
  return 'opencode';
}

/** Targets for this run: the flag, else what the last install recorded, else a question at a terminal, else OpenCode. */
export async function chooseTargets({ target, choice, marker, dryRun }) {
  if (choice) return TARGETS[choice];
  if (marker) return Array.isArray(marker.targets) ? marker.targets : TARGETS.opencode;
  if (dryRun || !process.stdin.isTTY || !process.stdout.isTTY) return TARGETS.opencode;
  const suggested = suggestedTarget(target);
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`Set the kit up for which agent? ${TARGET_NAMES.join(' / ')} [Enter = ${suggested}] `)).trim().toLowerCase();
    if (answer && !TARGETS[answer]) console.log(`[note] "${answer}" is not one of those; using ${suggested}.`);
    return TARGETS[answer] ?? TARGETS[suggested];
  } finally {
    rl.close();
  }
}

/**
 * Register the generated inventory as an OpenCode instruction so every session
 * starts with it: "what already exists" must be in context, not a file the
 * agent has to remember to open. Creates opencode.json when absent; otherwise
 * merges the entry into an existing `instructions` array without touching any
 * other key. An unparsable config is left alone (manual step below).
 */
export function ensureOpencodeInstructions(target, mode) {
  const file = path.join(target, 'opencode.json');
  const entry = DIGEST_INSTRUCTION;
  if (!existsSync(file)) {
    writeFileSync(
      file,
      `${JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        ...(mode === 'lean' ? {} : { instructions: [entry] }),
        // Filing a public issue is a human decision: the harness asks before
        // any issue is created or commented on, so an agent cannot do it alone.
        permissions: [
          { action: 'shell', resource: 'gh issue create*', effect: 'ask' },
          { action: 'shell', resource: 'gh issue comment*', effect: 'ask' },
        ],
      }, null, 2)}\n`,
    );
    console.log(
      mode === 'lean'
        ? `[ok] ${file} (lean: no always-on digest; gh issue create/comment require approval)`
        : `[ok] ${file} (registers ${entry}; gh issue create/comment require approval)`,
    );
    return;
  }
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[warn] ${file} is not valid JSON (${err.message}); add "${entry}" to "instructions" manually.`);
    return;
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    console.warn(`[warn] ${file} is not a JSON object; add "${entry}" to "instructions" manually.`);
    return;
  }
  const instructions = Array.isArray(config.instructions) ? config.instructions : [];
  if (mode === 'lean') {
    if (!instructions.includes(entry)) {
      console.log(`[ok] ${file} (lean: ${entry} is not registered)`);
      return;
    }
    config.instructions = instructions.filter((item) => item !== entry);
    writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
    console.log(`[ok] ${file} (lean: removed ${entry} from instructions — it is read on demand)`);
    return;
  }
  if (instructions.includes(entry)) {
    console.log(`[ok] ${file} already registers ${entry}`);
    return;
  }
  config.instructions = [...instructions, entry];
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`[ok] ${file} (added ${entry} to instructions)`);
}
