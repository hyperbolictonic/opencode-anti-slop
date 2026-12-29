/**
 * rule-gate.mjs
 *
 * Shared runner for the rule-table gates (`ui-guidelines`, `react-churn`).
 * Owns the flow both gates need: load config, parse shared flags, list rules,
 * collect findings under the scan root, report arming state, apply the baseline
 * ratchet and render findings. A gate supplies only its rules, scanner and
 * wording; the severity, baseline and exit-code contracts cannot drift apart.
 *
 * Zero dependencies.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { walk } from './lib.mjs';
import { applyIgnorePaths, outputMode } from './cli.mjs';
import { loadConfig } from './config.mjs';
import { baselineGate } from './baseline.mjs';
import { reportArming } from './arming.mjs';
import {
  applyRuleSeverity,
  printRuleList,
  reportRuleConfigWarnings,
  reportRuleFindings,
  ruleGateArgs,
  ruleSeverity,
} from './rule-config.mjs';

/**
 * Collect findings from every scanned file under `srcAbs`, applying ignore
 * globs and configured rule severities.
 */
export function collectRuleFindings(
  srcAbs,
  { extensions, ignorePaths = [], label, detect, rules = {}, options = {} },
) {
  const walked = walk(srcAbs, srcAbs, { extensions });
  const files = applyIgnorePaths(walked, ignorePaths, { label, src: srcAbs });
  const findings = [];
  for (const file of files) {
    const source = readFileSync(file.full, 'utf8');
    findings.push(...applyRuleSeverity(detect(source, file.rel, options), rules));
  }
  return { findings, scanned: files.length };
}

/** Report an empty scan as inert, naming the config key to fix. */
function reportInertScan(args, src, rootExists, opts) {
  reportArming({ state: 'inert', reason: opts.inertReason(rootExists), scanned: 0 });
  console.log(opts.inertMessage(src));
  // A snapshot of an inert scan is a legitimate shrink to zero, so let
  // --update-baseline clear a stale section instead of exiting before it.
  if (!args.updateBaseline) process.exit(0);
}

/** Say when nothing can fail, and report the arming state. */
function reportArmingState(args, rules, opts, scanned) {
  if (args.reportOnly) {
    reportArming({ state: 'report-only', reason: 'flag', scanned });
    return;
  }
  if (opts.rules.some((rule) => ruleSeverity(rules, rule.id) === 'error')) {
    reportArming({ state: 'armed', scanned });
    return;
  }
  console.log(
    '[note] no rule is set to "error": this gate is report-only and cannot fail.\n' +
      `       Promote one in anti-slop.config.json ${opts.section}.rules, e.g. { "${opts.exampleRule}": "error" }.`,
  );
  reportArming({ state: 'report-only', reason: 'all-warn', scanned });
}

/** Baseline gate flow shared by rule-table gates; exits on refused growth. */
function baselineDecision(args, section, errors, fixLine) {
  const byFile = errors.reduce((acc, f) => ({ ...acc, [f.file]: (acc[f.file] ?? 0) + 1 }), {});
  const decision = baselineGate({
    args,
    section,
    current: byFile,
    unit: 'error finding(s)',
    fixLine,
  });
  if (decision === 'fail') process.exit(args.reportOnly ? 0 : 1);
  return decision;
}

/**
 * Run one rule-table gate end to end. The gate supplies its rule table,
 * scanner, extensions and wording; the runner owns flags, baseline, arming,
 * reporting and the exit-code contract.
 */
export function runRuleGate(opts) {
  const config = loadConfig();
  const cfg = config[opts.section] ?? {};
  const args = ruleGateArgs({ argv: process.argv.slice(2), usage: opts.usage, cfg });
  if (args.list) {
    printRuleList(opts.rules);
    process.exit(0);
  }

  const srcAbs = path.resolve(args.src);
  const rootExists = existsSync(srcAbs);
  const mode = outputMode(args, config);
  const rules = cfg.rules && typeof cfg.rules === 'object' && !Array.isArray(cfg.rules) ? cfg.rules : {};
  const ignorePaths = opts.resolveIgnorePaths
    ? opts.resolveIgnorePaths(cfg)
    : (Array.isArray(cfg.ignorePaths) ? cfg.ignorePaths : []);
  reportRuleConfigWarnings({
    rules,
    ruleIds: opts.rules.map((rule) => rule.id),
    section: opts.section,
  });

  const { findings, scanned } = rootExists
    ? collectRuleFindings(srcAbs, {
        extensions: opts.extensions,
        ignorePaths,
        label: `${opts.section}.ignorePaths`,
        detect: opts.detect,
        rules,
        options: opts.scanOptions ? opts.scanOptions(cfg) : {},
      })
    : { findings: [], scanned: 0 };
  if (scanned === 0) reportInertScan(args, args.src, rootExists, opts);
  else reportArmingState(args, rules, opts, scanned);

  const errors = findings.filter((finding) => finding.severity === 'error');
  const decision = baselineDecision(args, opts.section, errors, opts.fixLine);
  if (scanned === 0) process.exit(0);
  if (findings.length === 0) {
    console.log(opts.emptyMessage(scanned));
    process.exit(0);
  }

  reportRuleFindings({ findings, errors, scanned, mode, ruleWidth: opts.ruleWidth });
  opts.afterReport?.({ findings, errors });
  process.exit(args.reportOnly ? 0 : decision === 'none' && errors.length > 0 ? 1 : 0);
}
