/**
 * react-churn-scan.mjs
 *
 * Zero-dependency source scanning for the React churn gate. This is a targeted
 * lexical scan, not a JSX/TypeScript parser: it strips comments and code-string
 * contents (leaving JSX text safe to scan), balances brackets, and extracts the
 * handful of shapes the rules judge. Misses are acceptable; false positives are
 * kept low by matching only identity-fresh expressions at reactive boundaries.
 */

import { lineOf } from './lib.mjs';

const ALLOC_METHODS = new Set([
  'filter', 'map', 'flatMap', 'slice', 'concat', 'sort', 'toSorted',
  'toReversed', 'toSpliced', 'reduce', 'reduceRight', 'reverse', 'flat',
]);
const TERMINAL_METHODS = new Set([
  'join', 'includes', 'indexOf', 'lastIndexOf', 'some', 'every', 'find',
  'findLast', 'findIndex', 'findLastIndex', 'at', 'toString', 'valueOf',
  'toLocaleString', 'charAt', 'startsWith', 'endsWith',
]);
const FRESH_CALL_RE = /^(?:Object\.(?:values|keys|entries|assign|fromEntries)|Array\.from)\s*\(/;

/** Index of the matching closing bracket for `openIdx`, or -1. */
export function matching(code, openIdx, open = '(', close = ')') {
  let depth = 0;
  for (let i = openIdx; i < code.length; i++) {
    if (code[i] === open) depth++;
    else if (code[i] === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** True when `ch` can be part of a JS identifier/word. */
const isWordChar = (ch) => /[A-Za-z0-9_$]/.test(ch ?? '');

/** Bracket nesting delta for one character. */
export function bracketDelta(c) {
  if (c === '(' || c === '[' || c === '{') return 1;
  if (c === ')' || c === ']' || c === '}') return -1;
  return 0;
}

/** Visit each index while at bracket depth 0; stop when `visit` returns a hit (index 0 included). */
function topLevelScan(text, visit) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (depth === 0) {
      const hit = visit(i, c);
      if (hit || hit === 0) return hit;
    }
    depth += bracketDelta(c);
  }
  return null;
}

/** Index of a closing quote for a string starting at `start`, or -1. */
function stringEnd(src, start, quote) {
  if (quote === "'" && isWordChar(src[start - 1])) return -1;
  if (quote !== '`') {
    for (let i = start + 1; i < src.length; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === quote) return i;
      if (src[i] === '\n') return -1;
    }
    return -1;
  }
  for (let i = start + 1; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '`') return i;
  }
  return -1;
}

/**
 * Remove comments and blank code-string contents while keeping newlines.
 * Apostrophes inside words and protocol `://` are left intact so plain JSX
 * text (`Don't`, `https://...`) cannot desynchronise bracket scanning.
 */
export function stripForScan(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/' && src[i - 1] !== ':') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += '\n'.repeat((src.slice(i, stop).match(/\n/g) ?? []).length);
      i = stop;
      continue;
    }
    if ((c === '"' || c === "'" || c === '`') && c !== '\\') {
      const end = stringEnd(src, i, c);
      if (end !== -1) {
        out += '""' + '\n'.repeat((src.slice(i, end + 1).match(/\n/g) ?? []).length);
        i = end + 1;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** Trimmed range `{ start, end, text }` inside `code`. */
export function trimRange(code, start, end) {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(code[s])) s++;
  while (e > s && /\s/.test(code[e - 1])) e--;
  return { start: s, end: e, text: code.slice(s, e) };
}

/** Split `code[start, end)` on top-level commas, returning trimmed ranges. */
export function splitTopLevel(code, start, end) {
  const parts = [];
  let depth = 0;
  let partStart = start;
  for (let i = start; i < end; i++) {
    const c = code[i];
    if (c === ',' && depth === 0) {
      parts.push(trimRange(code, partStart, i));
      partStart = i + 1;
    }
    depth += bracketDelta(c);
  }
  const last = trimRange(code, partStart, end);
  if (last.text || parts.length > 0) parts.push(last);
  return parts;
}

/** Strip balanced wrapping parentheses from an expression. */
function stripParens(expr) {
  let text = expr.trim();
  while (text.startsWith('(')) {
    const close = matching(text, 0, '(', ')');
    if (close !== text.length - 1) break;
    text = text.slice(1, close).trim();
  }
  return text;
}

/** First top-level method call regex match, if it is an allocating call. */
function allocationHit(expr) {
  return topLevelScan(expr, (i, c) => {
    if (c === '.' && expr[i - 1] !== '.') {
      const m = /^\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(expr.slice(i));
      if (m && ALLOC_METHODS.has(m[1])) {
        return { name: m[1], open: i + m[0].length - 1, index: i };
      }
    }
    const call = FRESH_CALL_RE.exec(expr.slice(i));
    if (call && (i === 0 || !isWordChar(expr[i - 1]))) {
      return { name: call[0].replace(/\s*\($/, ''), open: i + call[0].length - 1, index: i };
    }
    return null;
  });
}

/** Walk the chain after an allocating call; null when a terminal collapses it. */
function chainResult(expr, hit) {
  let name = hit.name;
  let close = matching(expr, hit.open, '(', ')');
  while (close !== -1) {
    let j = close + 1;
    while (j < expr.length && /\s/.test(expr[j])) j++;
    if (expr[j] === '?') j++;
    if (expr[j] === '[') return null; // element access collapses the fresh collection
    if (expr[j] !== '.') break;
    j++;
    while (j < expr.length && /\s/.test(expr[j])) j++;
    const m = /^([A-Za-z_$][\w$]*)/.exec(expr.slice(j));
    if (!m) break;
    name = m[1];
    let after = j + m[0].length;
    while (after < expr.length && /\s/.test(expr[after])) after++;
    if (expr[after] !== '(') {
      if (name === 'length' || name === 'size') return null;
      break;
    }
    if (TERMINAL_METHODS.has(name)) return null;
    if (!ALLOC_METHODS.has(name)) return name;
    const next = matching(expr, after, '(', ')');
    if (next === -1) break;
    close = next;
  }
  return name;
}

/** True when a `?? []` or `?? {}` fallback appears at the expression top level. */
function hasNullishContainer(expr) {
  return Boolean(
    topLevelScan(expr, (i, c) => {
      if (c !== '?' || expr[i + 1] !== '?') return false;
      const rest = expr.slice(i + 2).trim();
      return /^\[\s*\]/.test(rest) || /^\{\s*\}/.test(rest);
    }),
  );
}

/**
 * Classify an expression that creates a fresh reference: `object literal`,
 * `array literal`, `callback`, `new object`, `<method>() result`, or
 * `nullish fallback`; null when it is a stable/primitive expression.
 */
export function freshKind(raw) {
  const expr = stripParens(raw);
  if (!expr) return null;
  if (expr.startsWith('{')) return 'object literal';
  if (expr.startsWith('[')) return 'array literal';
  if (/^(?:async\s+)?(?:function\b|(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.test(expr)) {
    return 'callback';
  }
  if (/^new\s+[A-Za-z_$]/.test(expr)) return 'new object';
  if (hasNullishContainer(expr)) return 'nullish fallback';
  const hit = allocationHit(expr);
  if (hit) {
    const result = chainResult(expr, hit);
    if (result) return `${result}() result`;
  }
  return null;
}

/**
 * Name of a derived collection allocation (`filter()`, `values()`, `Set()`),
 * or null when `raw` is not a top-level allocating call.
 */
export function derivedKind(raw) {
  const expr = stripParens(raw);
  if (!expr) return null;
  const ctor = /^new\s+(Set|Map)\s*\(/.exec(expr);
  if (ctor) return `new ${ctor[1]}()`;
  const hit = allocationHit(expr);
  if (!hit) return null;
  const result = chainResult(expr, hit);
  return result ? `${result}()` : null;
}

/** Parse one JSX opening tag at `start`; null when it is not a valid tag. */
function parseTag(code, start, name) {
  let i = start + 1 + name.length;
  const attrs = [];
  while (i < code.length) {
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code[i] === '>' || (code[i] === '/' && code[i + 1] === '>')) {
      return { name, start, attrs, end: code[i] === '>' ? i : i + 1, line: lineOf(code, start) };
    }
    if (code[i] === '{') {
      const close = matching(code, i, '{', '}');
      if (close === -1) return null;
      i = close + 1;
      continue;
    }
    const attr = /^([A-Za-z_$][\w$:-]*)/.exec(code.slice(i));
    if (!attr) return null;
    const attrName = attr[1];
    const attrAt = i;
    i += attr[0].length;
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code[i] !== '=') {
      attrs.push({ name: attrName, kind: 'boolean', line: lineOf(code, attrAt) });
      continue;
    }
    i++;
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code[i] === '"' || code[i] === "'") {
      const quote = code[i++];
      while (i < code.length && code[i] !== quote) i++;
      if (i >= code.length) return null;
      i++;
      attrs.push({ name: attrName, kind: 'string', line: lineOf(code, attrAt) });
    } else if (code[i] === '{') {
      const close = matching(code, i, '{', '}');
      if (close === -1) return null;
      attrs.push({
        name: attrName,
        kind: 'expr',
        expr: code.slice(i + 1, close).trim(),
        line: lineOf(code, attrAt),
      });
      i = close + 1;
    } else {
      return null;
    }
  }
  return null;
}

/**
 * JSX opening tags with their attributes. Handles quoted, braced and spread
 * attributes; ignores closing tags and non-tag `<` characters.
 */
export function scanTags(code) {
  const tags = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] !== '<' || code[i + 1] === '/' || code[i + 1] === '!' || code[i + 1] === '?') continue;
    const m = /^<([A-Za-z][\w$]*(?:\.[A-Za-z][\w$]*)*)/.exec(code.slice(i));
    if (!m) continue;
    const parsed = parseTag(code, i, m[1]);
    if (!parsed) continue;
    tags.push(parsed);
    i = parsed.end;
  }
  return tags;
}

/**
 * Same-file `memo(...)`/`React.memo(...)` declarations mapped to whether they
 * pass a custom second-argument comparator. Imported memo components are
 * intentionally invisible to this lexical scan.
 */
export function findMemoDeclarations(code) {
  const decls = new Map();
  for (const match of code.matchAll(/\b(?:React\.)?memo\s*\(/g)) {
    const before = code.slice(Math.max(0, match.index - 12), match.index);
    if (/\bfunction\s+$/.test(before)) continue;
    const open = match.index + match[0].length - 1;
    const close = matching(code, open, '(', ')');
    if (close === -1) continue;
    const args = splitTopLevel(code, open + 1, close);
    const second = args[1]?.text ?? '';
    const customComparator = Boolean(second && !/^(?:undefined|null)$/.test(second));
    const head = code.slice(Math.max(0, match.index - 200), match.index);
    const lhs = /(?:const|let|var)\s+([A-Z][\w$]*)\s*(?::[^=]+)?=\s*$/.exec(head);
    const inner = /^\s*(?:async\s+)?function\s+([A-Z][\w$]*)\s*\(/.exec(args[0]?.text ?? '');
    const bare = /^\s*([A-Z][\w$]*)\s*$/.exec(args[0]?.text ?? '');
    const names = new Set();
    if (lhs) names.add(lhs[1]);
    if (inner) names.add(inner[1]);
    if (names.size === 0 && bare) names.add(bare[1]);
    for (const name of names) {
      const previous = decls.get(name);
      decls.set(name, {
        customComparator: Boolean(customComparator || previous?.customComparator),
      });
    }
  }
  return decls;
}

/** Index of the first top-level `=>` in `text`, or -1. */
export function topLevelArrow(text) {
  const hit = topLevelScan(text.slice(0, -1), (i, c) => (c === '=' && text[i + 1] === '>' ? i : null));
  return hit ?? -1;
}

/** End of a `return <expr>` inside a selector block body. */
function returnEnd(body, start) {
  let depth = 0;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (c === ';' && depth === 0) return i;
    depth += bracketDelta(c);
  }
  return body.length;
}

/** Top-level argument lists for calls matching a hook regex. */
function hookArguments(code, pattern) {
  const out = [];
  for (const match of code.matchAll(pattern)) {
    const before = code.slice(Math.max(0, match.index - 14), match.index);
    if (/\b(?:function|const|let|var)\s+$/.test(before)) continue;
    const open = match.index + match[0].length - 1;
    const close = matching(code, open, '(', ')');
    if (close !== -1) out.push(splitTopLevel(code, open + 1, close));
  }
  return out;
}

/**
 * Inline selector expressions passed to `use*Store`, `useStore` or
 * `useSelector`, with their source lines. `useShallow` wrappers are skipped.
 */
export function storeSelectorExpressions(code) {
  const out = [];
  const calls = hookArguments(code, /\b(use[A-Z][A-Za-z0-9_]*Store|useStore|useSelector)\s*\(/g);
  for (const args of calls) {
    const first = args[0];
    if (!first || !first.text) continue;
    if (/^(?:useShallow|shallow)\s*\(/.test(first.text)) continue;
    const arrow = topLevelArrow(first.text);
    if (arrow === -1) continue;
    const body = trimRange(first.text, arrow + 2, first.text.length);
    if (!body.text) continue;
    if (!body.text.startsWith('{')) {
      out.push({ expr: body.text, line: lineOf(code, first.start + body.start) });
      continue;
    }
    const innerStart = body.start + 1;
    const innerEnd = body.end - 1;
    const bodyText = first.text.slice(innerStart, innerEnd);
    for (const ret of bodyText.matchAll(/\breturn\s+/g)) {
      const start = ret.index + ret[0].length;
      const range = trimRange(bodyText, start, returnEnd(bodyText, start));
      if (range.text) {
        out.push({
          expr: range.text,
          line: lineOf(code, first.start + innerStart + range.start),
        });
      }
    }
  }
  return out;
}

/**
 * Dependency expressions in `useEffect`/`useLayoutEffect`/`useInsertionEffect`
 * arrays, with their source lines.
 */
export function effectDependencyExpressions(code) {
  const out = [];
  const calls = hookArguments(code, /\b(useEffect|useLayoutEffect|useInsertionEffect)\s*\(/g);
  for (const args of calls) {
    if (args.length < 2 || !args[1].text.startsWith('[')) continue;
    const bracketClose = matching(code, args[1].start, '[', ']');
    if (bracketClose === -1) continue;
    for (const item of splitTopLevel(code, args[1].start + 1, bracketClose)) {
      if (item.text) out.push({ expr: item.text, line: lineOf(code, item.start) });
    }
  }
  return out;
}

/** Balanced `useMemo`/`useCallback` call ranges in `code`. */
function memoRanges(code) {
  const ranges = [];
  for (const match of code.matchAll(/\b(?:useMemo|useCallback)\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const close = matching(code, open, '(', ')');
    if (close !== -1) ranges.push([match.index, close]);
  }
  return ranges;
}

/**
 * Chains of two or more allocating collection calls outside `useMemo` or
 * `useCallback`, with their source lines and chain end index.
 */
export function collectionChains(code) {
  const out = [];
  const ranges = memoRanges(code);
  const insideMemo = (index) => ranges.some(([start, end]) => index >= start && index <= end);
  const re = /\.\s*(filter|map|flatMap|slice|concat|sort|toSorted|toReversed|toSpliced|reduce|reduceRight|reverse|flat)\s*\(/g;
  let coveredUntil = -1;
  for (const match of code.matchAll(re)) {
    if (match.index <= coveredUntil || insideMemo(match.index)) continue;
    const methods = [match[1]];
    let close = matching(code, match.index + match[0].length - 1, '(', ')');
    if (close === -1) continue;
    while (true) {
      const rest = code.slice(close + 1);
      const next = /^\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)\s*\(/.exec(rest);
      if (!next || !ALLOC_METHODS.has(next[1])) break;
      const nextOpen = close + 1 + next[0].length - 1;
      const nextClose = matching(code, nextOpen, '(', ')');
      if (nextClose === -1) break;
      methods.push(next[1]);
      close = nextClose;
    }
    if (methods.length < 2) continue;
    out.push({ line: lineOf(code, match.index), methods });
    coveredUntil = close;
  }
  return out;
}
