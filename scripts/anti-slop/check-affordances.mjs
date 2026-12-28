#!/usr/bin/env node
/**
 * check-affordances.mjs
 *
 * One primitive per interaction. A hand-rolled drag, split, tab strip, modal,
 * menu or select/combobox is a shared affordance: implement it once, consume
 * it everywhere. The gate reads `@affordance <capability> - <summary>` on the
 * component that owns an interaction - the interaction-level twin of `@surface`
 * - and fails when:
 *   - two components declare the same capability;
 *   - a component implements an interaction signature but declares no owner;
 *   - a configured controlOwners rule is implemented outside its canonical owner.
 * `--write` generates docs/AFFORDANCES.md; `--candidates` lists the untagged
 * implementations without failing. Vendored primitives under a `ui/` directory
 * are exempt, like `@primitive` blocks for surfaces.
 *
 * Signatures are deliberately ARIA/gesture *implementations*, not component
 * usage: rendering `<Dialog>` consumes a primitive, `role="dialog"` is one.
 * Exact and offline; no ranking, no model.
 *
 * Usage:
 *   node scripts/anti-slop/check-affordances.mjs [--src src] [--list] [--write]
 *        [--candidates] [--report-only]
 * Config: anti-slop.config.json "affordances" section (src, reportPath, allow).
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk } from './lib.mjs';
import { gateArgs, resolveScanTarget, outputMode } from './cli.mjs';
import { loadConfig } from './config.mjs';
import { reportArming } from './arming.mjs';
import { capRows, printHidden } from './gate-report.mjs';
import { checkCatalog, guardEmptyWrite } from './catalog-doc.mjs';
import {
  SIGNATURES,
  newSignatures,
  ownerViolations,
  signaturesIn,
  untagged,
  validateControlOwners,
} from './affordance-policy.mjs';

/** Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. */
export { SIGNATURES, signaturesIn, newSignatures, untagged, ownerViolations };

const EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
const AFFORDANCE_RE = /@affordance\s+([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)\s+-\s+(\S.*)/;

/** One-line rider on the tag, the summary trimmed of a trailing comment end. */
function tagText(value) {
  return value?.replace(/\s*\*\/\s*$/, '').trim();
}

/** Every `@affordance` declaration in one file, with its line. */
export function extractAffordances(source) {
  const found = [];
  source.split(/\r?\n/).forEach((line, index) => {
    const match = line.match(AFFORDANCE_RE);
    if (!match) return;
    found.push({ capability: match[1], summary: tagText(match[2]), line: index + 1 });
  });
  return found;
}

/**
 * Every declared owner and every untagged implementation under `srcAbs`, plus
 * every file implementing a signature (for configured owner rules). Exported
 * so the ledger and the gate always describe the same scan.
 */
export function collectAffordances(srcAbs, cfg = {}) {
  const files = walk(srcAbs, srcAbs, { extensions: EXT });
  const owners = [];
  const undeclared = [];
  const implementations = [];
  for (const file of files) {
    const source = readFileSync(file.full, 'utf8');
    const declared = extractAffordances(source);
    for (const entry of declared) owners.push({ ...entry, file: file.rel });
    const kinds = signaturesIn(source, cfg);
    if (kinds.length > 0) {
      implementations.push({ file: file.rel, kinds });
      if (declared.length === 0) undeclared.push({ file: file.rel, kinds });
    }
  }
  return { owners, undeclared, implementations, scanned: files.length };
}

/** Capabilities declared by more than one file, with all the claimants. */
export function findCollisions(owners) {
  const byCapability = new Map();
  for (const owner of owners) {
    const claimants = byCapability.get(owner.capability) ?? [];
    claimants.push(owner);
    byCapability.set(owner.capability, claimants);
  }
  return [...byCapability.entries()]
    .filter(([, claimants]) => claimants.length > 1)
    .map(([capability, claimants]) => ({ capability, claimants }));
}

/** Markdown ledger for the owners the gate found. */
function renderLedger(owners) {
  const rows = [...owners]
    .sort((a, b) => a.capability.localeCompare(b.capability))
    .map(
      (entry) =>
        `| \`${entry.capability}\` | \`${entry.file}\` | ${entry.summary.replace(/\|/g, '\\|')} |`,
    );
  return [
    '# Affordances',
    '',
    '<!-- generated: node scripts/anti-slop/check-affordances.mjs --write -->',
    '',
    'One row per interaction. A capability owns exactly one implementation.',
    '',
    '| Capability | Owner | What it does |',
    '|---|---|---|',
    ...rows,
    '',
    'Declare one with `@affordance <capability> - <summary>` on the component that',
    'implements the gesture. Find one before building one:',
    '`node scripts/anti-slop/check-affordances.mjs --candidates`.',
    '',
  ].join('\n');
}

/** Human-readable signature list for one file, e.g. "pointer-drag, separator". */
function describe(kinds) {
  return kinds
    .map((kind) => SIGNATURES.find((signature) => signature.kind === kind))
    .filter(Boolean)
    .map((signature) => `${signature.kind} (${signature.summary})`)
    .join(', ');
}

/** Print configured-owner violations; shared by full and summary rendering. */
function printViolations(violations, mode) {
  if (mode === 'summary') {
    for (const v of violations) {
      console.error(`Control owner violation in ${v.file}: ${v.capability} is owned by ${v.owner}`);
    }
    return;
  }
  for (const v of violations) {
    console.error(
      `Control owner violation in ${v.file}: it implements ${v.kind}, but ${v.capability} is owned by ${v.owner}.`,
    );
    console.error(`  Fix: implement the control only in ${v.owner}, or import that owner here.`);
  }
}

/** Report duplicates, untagged implementations and configured-owner violations. */
function report({ owners, undeclared, implementations, scanned }, allow, mode = 'full', cfg = {}) {
  const collisions = findCollisions(owners);
  const stray = untagged(undeclared, allow, cfg);
  const violations = ownerViolations(implementations ?? [], cfg, allow);
  if (collisions.length === 0 && stray.length === 0 && violations.length === 0) {
    console.log(
      `[ok] Affordances owned once (${owners.length} owner(s), ${scanned} file(s) scanned).`,
    );
    if (owners.length === 0) {
      console.log(
        '    No interaction signatures found. If this repo implements drags, splits,\n' +
          '    tabs, modals, menus or selects by hand, tag the owner with\n' +
          '    `@affordance <capability> - <summary>` so the gate can enforce it.',
      );
    }
    return 0;
  }
  // `--summary` renders one line per finding, capped; full mode keeps the
  // per-claimant detail. The failure count and exit code are identical.
  if (mode === 'summary') {
    const rows = [
      ...collisions.map(
        ({ capability, claimants }) =>
          `Duplicate affordance "${capability}": ${claimants.map((c) => `${c.file}:${c.line}`).join(', ')}`,
      ),
      ...stray.map((entry) => `Untagged interaction in ${entry.file}: ${describe(entry.kinds)}`),
      ...violations.map(
        (v) => `Control owner violation in ${v.file}: ${v.capability} is owned by ${v.owner}`,
      ),
    ];
    const { shown, hidden } = capRows(rows, mode);
    for (const row of shown) console.error(row);
    printHidden(hidden, 'finding(s)');
  } else {
    for (const { capability, claimants } of collisions) {
      console.error(`Duplicate affordance "${capability}":`);
      for (const claimant of claimants) {
        console.error(`  ${claimant.file}:${claimant.line} declares it`);
      }
      console.error('  Fix: keep one owner and import it; delete the other implementation.');
    }
    for (const entry of stray) {
      console.error(`Untagged interaction in ${entry.file}: ${describe(entry.kinds)}`);
    }
    printViolations(violations, mode);
  }
  if (stray.length > 0) {
    console.error(
      '\n  Fix: reuse the existing owner for that interaction, or declare it here with\n' +
        '  `@affordance <capability> - <summary>`. Genuine exceptions go in\n' +
        '  affordances.allow or under vendored ui/ (anti-slop.config.json).',
    );
  }
  return collisions.length + stray.length + violations.length;
}

/** `--candidates`: untagged implementations, advisory only. */
function reportCandidates({ undeclared, scanned }, allow, cfg = {}) {
  const stray = untagged(undeclared, allow, cfg);
  console.log(
    `Affordance candidates: ${stray.length} untagged implementation(s) in ${scanned} file(s).\n` +
      'Advisory: the gate reads @affordance tags; this lists what has none.',
  );
  for (const entry of stray) console.log(`  ${entry.file}  ${describe(entry.kinds)}`);
}

/**
 * `--check` / `--write`: verify or regenerate the ledger. Returns an exit code,
 * or null when neither flag is set. `--write` refuses to blank a non-empty
 * ledger from an inert scan unless `--force` is passed.
 */
function catalogMode(args, cfg, found) {
  const label = cfg.reportPath ?? 'docs/AFFORDANCES.md';
  if (args.check) {
    reportArming({ state: 'armed', scanned: found.scanned });
    return checkCatalog({
      target: path.resolve(label),
      label,
      expected: renderLedger(found.owners),
      rows: found.owners.length,
      unit: 'owner',
      srcLabel: args.src,
      run: 'node scripts/anti-slop/check-affordances.mjs',
    });
  }
  if (!args.write) return null;
  const target = path.resolve(label);
  const refuse = guardEmptyWrite({
    target,
    rows: found.owners.length,
    force: Boolean(args.force),
    label,
    unit: 'owner',
    srcLabel: args.src,
  });
  if (refuse) return 1;
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, renderLedger(found.owners), 'utf8');
  console.log(`[ok] Wrote ${path.relative(process.cwd(), target)} (${found.owners.length} owner(s)).`);
  return 0;
}

function main() {
  const config = loadConfig();
  const cfg = config.affordances ?? {};
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage:
      'Usage: node check-affordances.mjs [--src src] [--list] [--write [--force]] [--check] [--candidates] [--report-only] [--summary] [--no-summary]\n' +
      'Config: anti-slop.config.json "affordances" section (src, reportPath, allow,\n' +
      '        primitiveImports, controlOwners).\n' +
      'A component that implements a drag, split, tab strip, modal, menu or select/combobox\n' +
      'must own it with `@affordance <capability> - <summary>`; two owners of one\n' +
      'capability fail. Vendored primitives under a ui/ directory are exempt.',
    spec: {
      '--src': 'string',
      '--list': 'flag',
      '--write': 'flag',
      '--check': 'flag',
      '--force': 'flag',
      '--candidates': 'flag',
      '--report-only': 'flag',
      '--summary': 'flag',
      '--no-summary': 'flag',
    },
    defaults: { src: cfg.src ?? 'src' },
  });
  // `--summary` changes rendering only: same scan, same exit code, same arming.
  const mode = outputMode(args, config);

  const srcAbs = path.resolve(args.src);
  if (!existsSync(srcAbs)) {
    reportArming({ state: 'inert', reason: 'no-sources', scanned: 0 });
    console.log(`[inert] no sources under ${args.src} - the affordance gate cannot fail here.`);
    console.log('    Point affordances.src at your components directory to enable it.');
    process.exit(0);
  }
  for (const warning of validateControlOwners(cfg)) console.error(`[warn] ${warning}`);
  const allow = Array.isArray(cfg.allow) ? cfg.allow : [];
  const found = collectAffordances(srcAbs, cfg);

  const docExit = catalogMode(args, cfg, found);
  if (docExit !== null) process.exit(docExit);

  if (args.list) {
    for (const owner of [...found.owners].sort((a, b) => a.capability.localeCompare(b.capability))) {
      console.log(`${owner.capability}\t${owner.file}:${owner.line}\t${owner.summary}`);
    }
    console.log(`(${found.owners.length} owner(s), ${found.undeclared.length} untagged)`);
    process.exit(0);
  }

  if (args.candidates) {
    reportCandidates(found, allow, cfg);
    process.exit(0);
  }

  // Reported once, before the verdict: the findings path can exit 0 under
  // --report-only, and that run still scanned and judged.
  reportArming(
    args.reportOnly
      ? { state: 'report-only', reason: 'flag', scanned: found.scanned }
      : { state: 'armed', scanned: found.scanned },
  );
  const failures = report(found, allow, mode, cfg);
  if (failures > 0) process.exit(args.reportOnly ? 0 : 1);
  process.exit(0);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
