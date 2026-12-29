#!/usr/bin/env node
/**
 * check-react-churn.mjs
 *
 * Advisory React reference-churn gate. Flags fresh identities crossing a
 * boundary that compares by reference: store selectors, Context Provider
 * values, same-file memo() props, effect dependency arrays and derived
 * collection chains; plus list-shaped churn: heavy non-memo rows in `.map()`
 * and derived allocations inside `.map()` callbacks. It is not a render
 * profiler and not a replacement for ESLint's hook rules.
 *
 * Every rule defaults to `warn`; set a rule to `error` (fail) or `off` in
 * anti-slop.config.json `reactChurn.rules`. Only error findings are baselined,
 * so an all-warn preset records an empty ratchet: promote the rules first,
 * then --update-baseline.
 *
 * Zero dependencies. Uses lexical scanning (react-churn-scan.mjs and
 * react-churn-list.mjs), so inline selectors, inline `.map()` callbacks and
 * same-file memo declarations are the reliable scope.
 *
 * Usage:
 *   node check-react-churn.mjs [--src src] [--list] [--report-only] [--summary]
 *   node check-react-churn.mjs [--baseline file] [--update-baseline [--dry-run] [--force]]
 * Config: anti-slop.config.json "reactChurn" (src, rules, ignorePaths, heavyComponents).
 */

import { RULES, detect } from './react-churn.mjs';
import { isMainModule } from './rule-config.mjs';
import { runRuleGate } from './rule-gate.mjs';

const RULE_WIDTH = Math.max(22, ...RULES.map((rule) => rule.id.length));

if (isMainModule(import.meta.url)) {
  runRuleGate({
    section: 'reactChurn',
    rules: RULES,
    detect,
    extensions: ['.ts', '.tsx', '.js', '.jsx'],
    ruleWidth: RULE_WIDTH,
    exampleRule: 'react.fresh-store-selector',
    scanOptions: (cfg) => ({ heavyComponents: cfg.heavyComponents }),
    usage:
      'Usage: node check-react-churn.mjs [--src src] [--list] [--report-only] [--summary]\n' +
      '       node check-react-churn.mjs [--baseline file] [--update-baseline] [--force]\n' +
      'Config: anti-slop.config.json "reactChurn" (src, rules: { "react.fresh-store-selector": "error" | "warn" | "off" }, heavyComponents).\n' +
      'Rules default to warn; only `error` rules fail. Baseline records error findings only.',
    fixLine:
      'Fix: correct the finding, or set the rule to warn/off in reactChurn.rules if it is not a defect here.',
    emptyMessage: (scanned) => `[ok] 0 React churn finding(s) in ${scanned} file(s).`,
    inertReason: (rootExists) => (rootExists ? 'no-files' : 'no-sources'),
    inertMessage: (src) =>
      `[inert] no .ts/.tsx/.js/.jsx file under '${src}' - the React churn gate scanned nothing.\n` +
      '        Point "reactChurn.src" at the React source (e.g. "src"), or record that this repo has no React surface.',
  });
}
