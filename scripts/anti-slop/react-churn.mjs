/**
 * react-churn.mjs
 *
 * Rule table for the React churn gate. Each rule asks one question about a
 * reference-identity boundary: does a fresh object, array or function cross a
 * place that compares by identity (store selector, Context value, memo child
 * prop, effect dependency, or a derived render-time collection chain)?
 *
 * These are statically visible candidates, not proof of a slow render. Every
 * rule defaults to warn; promote one to error once the repo is clean and
 * baselined. The scan is lexical (see react-churn-scan.mjs) and deliberately
 * limited: inline store selectors and same-file memo declarations only.
 */

import {
  collectionChains,
  effectDependencyExpressions,
  findMemoNames,
  freshKind,
  scanTags,
  storeSelectorExpressions,
  stripForScan,
} from './react-churn-scan.mjs';

/** Shorten an expression for a finding message without losing its shape. */
function snippet(expr, max = 48) {
  const clean = expr.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

/** Findings for fresh expression attributes on tags matching a predicate. */
function exprAttrFindings(tags, matchesTag, matchesAttr, message) {
  const found = [];
  for (const tag of tags) {
    if (!matchesTag(tag)) continue;
    for (const attr of tag.attrs) {
      if (attr.kind !== 'expr' || (matchesAttr && !matchesAttr(attr, tag))) continue;
      const kind = freshKind(attr.expr);
      if (kind) found.push({ line: attr.line, message: message(kind, tag, attr) });
    }
  }
  return found;
}

/**
 * Rule table. Each check returns [{ line, message }] for one scanned source.
 */
export const RULES = [
  {
    id: 'react.fresh-store-selector',
    summary: 'store selector returns a new array/object/function on each update',
    check({ code }) {
      const found = [];
      for (const selector of storeSelectorExpressions(code)) {
        const kind = freshKind(selector.expr);
        if (!kind) continue;
        found.push({
          line: selector.line,
          message:
            `store selector returns a fresh ${kind} on each update; ` +
            'select raw state and derive with useMemo, or wrap the selector with useShallow',
        });
      }
      return found;
    },
  },
  {
    id: 'react.context-inline-value',
    summary: 'Context Provider gets an inline object/array/function value',
    check({ tags }) {
      return exprAttrFindings(
        tags,
        (tag) => tag.name.endsWith('.Provider') || /Context$/.test(tag.name),
        (attr) => attr.name === 'value',
        (kind, tag) =>
          `inline ${kind} as ${tag.name} value; every consumer re-renders when it changes - ` +
          'memoize the value or split changing state from stable actions',
      );
    },
  },
  {
    id: 'react.memo-inline-prop',
    summary: 'inline prop on a same-file memo() component defeats memo',
    check({ tags, memoNames }) {
      if (memoNames.size === 0) return [];
      return exprAttrFindings(
        tags,
        (tag) => memoNames.has(tag.name),
        (attr) => attr.name !== 'key' && attr.name !== 'ref',
        (kind, tag, attr) =>
          `inline ${kind} prop \`${attr.name}\` on memo component \`${tag.name}\` defeats memo; ` +
          'stabilize it with useMemo/useCallback or hoist it',
      );
    },
  },
  {
    id: 'react.unstable-effect-dep',
    summary: 'effect dependency is recreated every render',
    check({ code }) {
      const found = [];
      for (const dep of effectDependencyExpressions(code)) {
        const kind = freshKind(dep.expr);
        if (!kind) continue;
        found.push({
          line: dep.line,
          message:
            `effect dependency \`${snippet(dep.expr)}\` is a fresh ${kind} each render; ` +
            'hoist it, memoize it, or depend on a primitive',
        });
      }
      return found;
    },
  },
  {
    id: 'react.derived-collection-chain',
    summary: 'chained collection transforms outside useMemo (memoization candidate)',
    check({ code, fileName }) {
      const found = [];
      if (!/\.[jt]sx$/i.test(fileName)) return found;
      for (const chain of collectionChains(code)) {
        found.push({
          line: chain.line,
          message:
            `collection chain allocates ${chain.methods.length} times ` +
            `(${chain.methods.slice(0, 3).join(' -> ')}); if this runs during render, ` +
            'memoize it or move it to the data boundary',
        });
      }
      return found;
    },
  },
];

/**
 * Every finding in one source, with the rule id attached and deterministic
 * line/rule ordering.
 */
export function detect(source, fileName = 'file.tsx') {
  const known = new Set(RULES.map((rule) => rule.id));
  if (known.size !== RULES.length) throw new Error('duplicate rule id');
  const code = stripForScan(source);
  const context = {
    code,
    fileName,
    tags: scanTags(code),
    memoNames: findMemoNames(code),
  };
  const found = [];
  for (const rule of RULES) {
    for (const hit of rule.check(context)) {
      found.push({ rule: rule.id, file: fileName, line: hit.line, message: hit.message });
    }
  }
  return found.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}
