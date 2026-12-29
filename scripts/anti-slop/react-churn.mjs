/**
 * react-churn.mjs
 *
 * Rule table for the React churn gate. Each rule asks one question about a
 * reference-identity boundary or a list render boundary: does a fresh object,
 * array or function cross a place that compares by identity (store selector,
 * Context value, memo child prop, effect dependency, derived chain), or does a
 * `.map()` render heavy/non-memo rows or recompute derived props per row?
 *
 * These are statically visible candidates, not proof of a slow render. Every
 * rule defaults to warn; promote one to error once the repo is clean and
 * baselined. The scan is lexical (see react-churn-scan.mjs and
 * react-churn-list.mjs) and deliberately limited: inline store selectors,
 * same-file memo declarations and inline `.map()` callbacks only.
 */

import {
  collectionChains,
  effectDependencyExpressions,
  findMemoDeclarations,
  freshKind,
  derivedKind,
  scanTags,
  storeSelectorExpressions,
  stripForScan,
} from './react-churn-scan.mjs';
import {
  componentBodies,
  derivedDeclarations,
  isComponentTagName,
  mapCallbacks,
  tagsInRange,
} from './react-churn-list.mjs';

/** Built-in heavy components; `reactChurn.heavyComponents` adds repo names. */
export const DEFAULT_HEAVY_COMPONENTS = [
  'Markdown',
  'MarkdownRenderer',
  'Mermaid',
  'Chart',
  'A2uiSurface',
  'VirtualList',
  'CodeEditor',
];

/** A non-memo same-file component this many JSX tags wide counts as heavy. */
const HEAVY_MIN_TAGS = 4;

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

/** True when `expr` references identifier `name` as a whole word. */
function referencesName(expr, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`).test(expr);
}

/** Props on scoped JSX tags whose expression reads local variable `name`. */
function localPropTargets(scopedTags, name) {
  const targets = [];
  for (const tag of scopedTags) {
    for (const attr of tag.attrs) {
      if (attr.kind !== 'expr' || attr.name === 'key' || attr.name === 'ref') continue;
      if (referencesName(attr.expr, name)) targets.push(tag);
    }
  }
  return targets;
}

/** True when every target tag is a same-file memo() with a custom comparator. */
function absorbedByComparators(targets, memoDeclarations) {
  return targets.every((tag) => memoDeclarations.get(tag.name)?.customComparator);
}

/** Findings for derived local variables passed to props inside a map callback. */
function derivedLocalFindings(code, callback, scopedTags, memoDeclarations) {
  const found = [];
  for (const decl of derivedDeclarations(code, callback.start, callback.end)) {
    const targets = localPropTargets(scopedTags, decl.name);
    if (targets.length === 0 || absorbedByComparators(targets, memoDeclarations)) continue;
    found.push({
      line: decl.line,
      message:
        `\`${decl.name}\` derives a fresh \`${decl.kind}\` inside \`${callback.receiver}.map\` and passes it to a row prop; ` +
        'hoist or memoize it, or give the row a custom comparator',
    });
  }
  return found;
}

/** Findings for inline derived collection props inside a map callback. */
function derivedInlineFindings(callback, scopedTags, memoDeclarations, seen) {
  const found = [];
  for (const tag of scopedTags) {
    if (!isComponentTagName(tag.name) || memoDeclarations.has(tag.name)) continue;
    for (const attr of tag.attrs) {
      if (attr.kind !== 'expr' || attr.name === 'key' || attr.name === 'ref') continue;
      const kind = derivedKind(attr.expr);
      if (!kind) continue;
      const key = `attr:${tag.start}:${attr.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({
        line: attr.line,
        message:
          `inline \`${kind}\` prop \`${attr.name}\` on \`${tag.name}\` inside \`${callback.receiver}.map\` recomputes for every row; ` +
          'hoist or memoize it outside the list',
      });
    }
  }
  return found;
}

/** Findings for heavy non-memo components rendered inside `.map()` callbacks. */
function heavyListFindings(code, context) {
  const { tags, componentBodies, memoDeclarations, heavyComponents } = context;
  const found = [];
  const seen = new Set();
  for (const callback of mapCallbacks(code)) {
    for (const tag of tagsInRange(code, tags, callback)) {
      if (!isComponentTagName(tag.name) || seen.has(tag.start)) continue;
      if (memoDeclarations.has(tag.name)) continue;
      const body = componentBodies.get(tag.name);
      const known = heavyComponents.has(tag.name);
      if (!body && !known) continue;
      const tagCount = body ? tagsInRange(code, tags, body).length : 0;
      if (!known && tagCount < HEAVY_MIN_TAGS) continue;
      seen.add(tag.start);
      const detail = known ? 'known heavy component' : `${tagCount} JSX tags`;
      found.push({
        line: tag.line,
        message:
          `\`${callback.receiver}.map\` renders non-memo component \`${tag.name}\` (${detail}); ` +
          'wrap it in memo() or split the list so unchanged rows skip re-rendering',
      });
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
    summary: 'inline prop on a same-file memo() without a comparator defeats memo',
    check({ tags, memoDeclarations }) {
      if (memoDeclarations.size === 0) return [];
      return exprAttrFindings(
        tags,
        (tag) =>
          memoDeclarations.has(tag.name) &&
          !memoDeclarations.get(tag.name).customComparator,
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
  {
    id: 'react.unmemoized-heavy-list',
    summary: 'list .map() renders a heavy component without a memo boundary',
    check({ code, fileName, tags, componentBodies: bodies, memoDeclarations, heavyComponents }) {
      if (!/\.[jt]sx$/i.test(fileName)) return [];
      return heavyListFindings(code, {
        tags,
        componentBodies: bodies,
        memoDeclarations,
        heavyComponents,
      });
    },
  },
  {
    id: 'react.derived-list-props',
    summary: 'derived allocation inside a list .map() callback is recomputed per row',
    check({ code, fileName, tags, memoDeclarations }) {
      if (!/\.[jt]sx$/i.test(fileName)) return [];
      const found = [];
      const seen = new Set();
      for (const callback of mapCallbacks(code)) {
        const scopedTags = tagsInRange(code, tags, callback);
        for (const hit of derivedLocalFindings(code, callback, scopedTags, memoDeclarations)) {
          const key = `decl:${hit.line}`;
          if (seen.has(key)) continue;
          seen.add(key);
          found.push(hit);
        }
        found.push(...derivedInlineFindings(callback, scopedTags, memoDeclarations, seen));
      }
      return found;
    },
  },
];

/**
 * Every finding in one source, with the rule id attached and deterministic
 * line/rule ordering.
 */
export function detect(source, fileName = 'file.tsx', options = {}) {
  const known = new Set(RULES.map((rule) => rule.id));
  if (known.size !== RULES.length) throw new Error('duplicate rule id');
  const code = stripForScan(source);
  const tags = scanTags(code);
  const memoDeclarations = findMemoDeclarations(code);
  const jsxFile = /\.[jt]sx$/i.test(fileName);
  const extraHeavy = Array.isArray(options.heavyComponents) ? options.heavyComponents : [];
  const context = {
    code,
    fileName,
    tags,
    memoDeclarations,
    componentBodies: jsxFile ? componentBodies(code) : new Map(),
    heavyComponents: new Set([...DEFAULT_HEAVY_COMPONENTS, ...extraHeavy]),
  };
  const found = [];
  for (const rule of RULES) {
    for (const hit of rule.check(context)) {
      found.push({ rule: rule.id, file: fileName, line: hit.line, message: hit.message });
    }
  }
  return found.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}
