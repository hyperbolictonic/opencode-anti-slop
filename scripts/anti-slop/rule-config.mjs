/**
 * rule-config.mjs
 *
 * Shared severity, rule-id validation and rule-finding reporting for the
 * rule-table gates (UI guidelines and React churn). Keeping this in one place
 * stops the two gates from copying the same warn/error/off plumbing.
 *
 * Zero dependencies.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { gateArgs } from './cli.mjs';
import { validateBaselineArgs } from './baseline.mjs';

const RULE_GATE_FLAGS = {
  '--src': 'string',
  '--list': 'flag',
  '--report-only': 'flag',
  '--baseline': 'string',
  '--update-baseline': 'flag',
  '--dry-run': 'flag',
  '--summary': 'flag',
  '--no-summary': 'flag',
};

/** Shared CLI bootstrap for the rule-table gates: flags + baseline validation. */
export function ruleGateArgs({ argv, usage, cfg }) {
  const { args } = gateArgs({
    argv,
    usage,
    spec: RULE_GATE_FLAGS,
    defaults: { src: cfg.src ?? 'src' },
  });
  validateBaselineArgs(args);
  return args;
}

/** Print one `id<TAB>summary` row per rule for `--list`. */
export function printRuleList(rules) {
  for (const rule of rules) console.log(`${rule.id}\t${rule.summary}`);
}

/** True when this module is the process entry point, not an imported library. */
export function isMainModule(metaUrl) {
  return Boolean(process.argv[1] && metaUrl === pathToFileURL(path.resolve(process.argv[1])).href);
}

/** Valid per-rule severities. */
export const SEVERITIES = new Set(['warn', 'error', 'off']);

/**
 * Severity for one rule; anything unrecognised falls back to warn.
 */
export function ruleSeverity(rules, rule) {
  const value = rules?.[rule];
  return SEVERITIES.has(value) ? value : 'warn';
}

/**
 * Find unknown rule ids and bad severities before a gate runs.
 */
export function validateRuleConfig(rules = {}, ruleIds = []) {
  const known = new Set(ruleIds);
  const unknownRules = [];
  const badSeverities = [];
  for (const [rule, severity] of Object.entries(rules ?? {})) {
    if (!known.has(rule)) unknownRules.push(rule);
    else if (!SEVERITIES.has(severity)) badSeverities.push(`${rule}=${JSON.stringify(severity)}`);
  }
  return { unknownRules, badSeverities };
}

/**
 * Apply config severities; `off` rules are skipped, default is warn.
 */
export function applyRuleSeverity(findings, rules = {}) {
  return findings
    .map((finding) => ({ ...finding, severity: ruleSeverity(rules, finding.rule) }))
    .filter((finding) => finding.severity !== 'off');
}

/**
 * Print unknown-rule and bad-severity warnings for one config section.
 */
export function reportRuleConfigWarnings({ rules, ruleIds, section }) {
  const { unknownRules, badSeverities } = validateRuleConfig(rules, ruleIds);
  if (unknownRules.length > 0) {
    console.error(
      `[warn] ${section}.rules: unknown rule id(s): ${unknownRules.join(', ')} - ignored. ` +
        'Run with --list to see the ids.',
    );
  }
  if (badSeverities.length > 0) {
    console.error(
      `[warn] ${section}.rules: severity must be "warn", "error" or "off": ${badSeverities.join(', ')} - treated as warn.`,
    );
  }
}

/**
 * One line per finding, or one summary row per rule with its count and first
 * occurrence. The trailing totals always state how many rows were hidden.
 */
export function reportRuleFindings({ findings, errors, scanned, mode, ruleWidth = 22 }) {
  if (mode === 'summary') {
    const rows = new Map();
    for (const finding of findings) {
      const row = rows.get(finding.rule) ?? { severity: finding.severity, count: 0, first: finding };
      row.count += 1;
      rows.set(finding.rule, row);
    }
    for (const [rule, row] of rows) {
      console.log(
        `  ${row.severity.padEnd(5)} ${rule.padEnd(ruleWidth)} ${String(row.count).padStart(3)}  first ${row.first.file}:${row.first.line}`,
      );
    }
    const hidden = findings.length - rows.size;
    console.log(
      `\n${errors.length} error, ${findings.length - errors.length} warn in ${scanned} file(s).` +
        (hidden > 0 ? ` ${hidden} row(s) hidden; run without --summary for the full list.` : '') +
        (errors.length === 0 ? ' Warnings do not fail; set a rule to "error" to enforce it.' : ''),
    );
    return;
  }

  for (const finding of findings) {
    console.log(`  ${finding.severity.padEnd(5)} ${finding.rule}  ${finding.file}:${finding.line}  ${finding.message}`);
  }
  console.log(
    `\n${errors.length} error, ${findings.length - errors.length} warn in ${scanned} file(s).` +
      (errors.length === 0 ? ' Warnings do not fail; set a rule to "error" to enforce it.' : ''),
  );
}
