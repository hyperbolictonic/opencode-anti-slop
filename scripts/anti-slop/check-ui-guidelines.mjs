#!/usr/bin/env node
/**
 * check-ui-guidelines.mjs
 *
 * Deterministic UI checks lifted from the mechanically-decidable subset of the
 * Vercel Web Interface Guidelines. Rules are our own checks, not vendored prose.
 *
 * Upstream: https://github.com/vercel-labs/web-interface-guidelines (MIT,
 * (c) 2025 Vercel Labs), pinned at commit 434b7f9; the agent-skills snapshot's
 * `command.md` is pinned at its recorded SHA-256 d246b026... in docs/UI-REVIEW.md.
 *
 * Every rule defaults to `warn`; set a rule to `error` (fail) or `off` in
 * anti-slop.config.json `uiGuidelines.rules`. Baseline support makes adoption
 * possible without a cleanup PR: --update-baseline records current error counts.
 *
 * Zero dependencies, offline. A JSX parser is deliberately not used: targeted
 * tag scanning plus string extraction covers v1, at the cost of some misses.
 *
 * Usage:
 *   node check-ui-guidelines.mjs [--src src] [--list] [--report-only]
 *   node check-ui-guidelines.mjs [--baseline file] [--update-baseline [--dry-run] [--force]]
 * Config: anti-slop.config.json "uiGuidelines" (src, rules).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { context, RULES } from './ui-rules.mjs';
import { collectRuleFindings, runRuleGate } from './rule-gate.mjs';
import { applyRuleSeverity, ruleSeverity, validateRuleConfig } from './rule-config.mjs';
import { isMainModule } from './cli.mjs';

const EXTENSIONS = ['.tsx', '.jsx', '.ts', '.html', '.css'];

/** The rule table lives in ui-rules.mjs; re-exported so the gate stays the entry point. */
export { RULES };

/** Every finding in one source, with the rule id attached. */
export function detect(source, fileName = 'file.tsx', options = {}) {
  const known = new Set(RULES.map((rule) => rule.id));
  if (known.size !== RULES.length) throw new Error('duplicate rule id');
  const found = [];
  for (const rule of RULES) {
    for (const hit of rule.check({ ...context(source), options })) {
      found.push({ rule: rule.id, file: fileName, line: hit.line, message: hit.message });
    }
  }
  return found;
}

/** Severity for one rule; anything unrecognised falls back to warn. */
export { ruleSeverity };

/**
 * Config problems a typo would otherwise hide: an unknown rule id (disabled
 * nothing, silently) and an unknown severity (behaved as warn while printing
 * the misspelling). Both are reported, neither throws.
 */
export function validateRules(rules = {}) {
  return validateRuleConfig(rules, RULES.map((rule) => rule.id));
}

/** Apply config severities; `off` rules are skipped, default is warn. */
export function applySeverity(findings, rules = {}) {
  return applyRuleSeverity(findings, rules);
}

/** All findings under a scan root, with severities applied. */
export function collectFindings(srcAbs, rules = {}, { ignorePaths = [], options = {} } = {}) {
  return collectRuleFindings(srcAbs, {
    extensions: EXTENSIONS,
    ignorePaths,
    label: 'uiGuidelines.ignorePaths',
    detect,
    rules,
    options,
  });
}

/**
 * Vendor roots detected from a marker, never guessed from a folder name.
 *
 * A shadcn install ships `components.json` naming where its primitives live
 * (`aliases.ui`, e.g. `@/components/ui`). Those files are vendored: a missing
 * focus ring is fixed upstream, and a repo adopting the gate should not have to
 * rediscover that on day one. Derived from the project's own alias, so the
 * exemption follows its layout; a repo without the marker gets no exemption.
 */
export function vendorIgnorePaths(root) {
  const marker = path.join(root, 'components.json');
  if (!existsSync(marker)) return [];
  try {
    const config = JSON.parse(readFileSync(marker, 'utf8').replace(/^\uFEFF/, ''));
    const ui = config?.aliases?.ui;
    if (typeof ui !== 'string' || ui.trim() === '') return [];
    const aliased = ui.startsWith('@') || ui.startsWith('~');
    const tail = (aliased ? ui.slice(ui.indexOf('/') + 1) : ui).replace(/^\/+|\/+$/g, '');
    return tail ? [`**/${tail}/**`] : [];
  } catch {
    return [];
  }
}

/**
 * Ignore globs: an explicit `ignorePaths` wins (`[]` means "no exemptions at
 * all"); otherwise a shadcn marker exempts its own primitives, announced once so
 * the exemption is never silent.
 */
function resolveIgnorePaths(cfg) {
  const configured = Array.isArray(cfg.ignorePaths) ? cfg.ignorePaths : null;
  if (configured !== null) return configured;
  const vendor = vendorIgnorePaths(process.cwd());
  if (vendor.length > 0) {
    console.log(
      `[note] components.json found: ignoring ${vendor.join(', ')} by default (vendored shadcn\n` +
        '       primitives - fixes belong upstream). Set uiGuidelines.ignorePaths to change it, or [] to disable.',
    );
  }
  return vendor;
}

/**
 * Where a long class list should go, from the project's own stack. The advice is
 * deliberate about *several* utilities by concern: one monolith utility just
 * moves the unmaintainable list into CSS and stops it composing.
 */
function styleAdvice(root) {
  let deps = {};
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  } catch {
    deps = {};
  }
  const tailwind = deps.tailwindcss ?? deps['@tailwindcss/vite'] ?? deps['@tailwindcss/postcss'];
  if (!tailwind) {
    return (
      'No Tailwind detected: extract each concern into a CSS module class or a component variant, ' +
      'then compose them (e.g. `className={`${layout} ${surface}`}`).'
    );
  }
  const major = Number(String(tailwind).replace(/^[^\d]*/, '').split('.')[0]);
  return major >= 4
    ? 'Tailwind 4 detected: one `@utility` per concern (layout, surface, type), then compose them in markup (layout-composition skill).'
    : 'Tailwind 3 detected: one `@layer components` class per concern (`@apply` inside), then compose them in markup (layout-composition skill).';
}

function main() {
  runRuleGate({
    section: 'uiGuidelines',
    rules: RULES,
    detect,
    extensions: EXTENSIONS,
    exampleRule: '<rule-id>',
    usage:
      'Usage: node check-ui-guidelines.mjs [--src src] [--list] [--report-only] [--summary]\n' +
      '       node check-ui-guidelines.mjs [--baseline file] [--update-baseline]\n' +
      'Config: anti-slop.config.json "uiGuidelines" (src, rules: { "ui.outline-none": "error" | "warn" | "off" }).\n' +
      'Rules default to warn; only `error` rules fail. Baseline makes adoption incremental.\n' +
      'Attribution: Vercel Web Interface Guidelines (MIT), pinned commit 434b7f9.',
    fixLine:
      'Fix: correct the finding, or set the rule to warn/off in uiGuidelines.rules if it is not a defect here.',
    emptyMessage: (scanned) => `[ok] 0 UI guideline finding(s) in ${scanned} file(s).`,
    inertReason: () => 'no-ui',
    inertMessage: (src) =>
      `[inert] no .tsx/.jsx/.html/.css file under '${src}' - the UI guidelines gate scanned nothing.\n` +
      '        Point "uiGuidelines.src" at the UI (e.g. "demo" or "src"), or record that this repo has no UI surface.',
    resolveIgnorePaths,
    scanOptions: (cfg) => ({ bulkClassTokens: cfg.bulkClassTokens }),
    afterReport: ({ findings }) => {
      if (findings.some((finding) => finding.rule === 'ui.class-list-bulk')) {
        console.log(`\n  ${styleAdvice(process.cwd())}`);
      }
    },
  });
}

if (isMainModule(import.meta.url)) main();
