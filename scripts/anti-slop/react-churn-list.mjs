/**
 * react-churn-list.mjs
 *
 * List/JSX structure helpers for the React churn gate: locate `.map()`
 * callbacks and same-file component bodies, count rendered tags inside a
 * component, and find derived allocations inside map callbacks. This is a
 * lexical scan, not a JSX parser: misses are acceptable and false positives
 * are kept low by matching only component-shaped tags and allocating calls.
 */

import { lineOf } from './lib.mjs';
import {
  bracketDelta,
  derivedKind,
  matching,
  splitTopLevel,
  topLevelArrow,
  trimRange,
} from './react-churn-scan.mjs';

const isWordChar = (ch) => /[A-Za-z0-9_$]/.test(ch ?? '');

/** True for JSX component convention names (uppercase or dotted member). */
export function isComponentTagName(name) {
  return /^[A-Z]/.test(name) || name.includes('.');
}

/** Map source `index` back to a `.map` receiver name; `list` when non-trivial. */
function receiverBefore(code, index) {
  const head = code.slice(Math.max(0, index - 160), index);
  const match = /([A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[[^\]]*\])*)\s*$/.exec(head);
  return match ? match[1] : 'list';
}

/** Body interior range of a callback argument, or null when not inline. */
function callbackBody(code, arg) {
  if (/^(?:async\s+)?function\b/.test(arg.text)) {
    const sig = /^(?:async\s+)?function\b[^(]*\(/.exec(arg.text);
    if (!sig) return null;
    const paramOpen = arg.start + sig[0].length - 1;
    const paramClose = matching(code, paramOpen, '(', ')');
    if (paramClose === -1) return null;
    const bodyOpen = code.indexOf('{', paramClose + 1);
    if (bodyOpen === -1) return null;
    const bodyClose = matching(code, bodyOpen, '{', '}');
    return bodyClose === -1 ? null : { start: bodyOpen + 1, end: bodyClose };
  }
  const arrow = topLevelArrow(arg.text);
  if (arrow === -1) return null;
  const body = trimRange(arg.text, arrow + 2, arg.text.length);
  if (!body.text) return null;
  if (!body.text.startsWith('{')) {
    return { start: arg.start + body.start, end: arg.start + body.end };
  }
  const bodyOpen = arg.start + body.start;
  const bodyClose = matching(code, bodyOpen, '{', '}');
  return bodyClose === -1 ? null : { start: bodyOpen + 1, end: bodyClose };
}

/** Inline `.map()` callbacks with their receiver and body interior range. */
export function mapCallbacks(code) {
  const out = [];
  for (const match of code.matchAll(/(?:\?\.|\.)\s*map\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const close = matching(code, open, '(', ')');
    if (close === -1) continue;
    const first = splitTopLevel(code, open + 1, close)[0];
    if (!first?.text) continue;
    const body = callbackBody(code, first);
    if (!body) continue;
    out.push({
      line: lineOf(code, match.index),
      receiver: receiverBefore(code, match.index),
      start: body.start,
      end: body.end,
    });
  }
  return out;
}

/** First `{` after a function signature (skipping a return annotation). */
function bodyBrace(code, from) {
  const limit = Math.min(code.length, from + 300);
  for (let i = from; i < limit; i++) {
    if (code[i] === '{') return i;
    if (code[i] === ';') return -1;
  }
  return -1;
}

/** Block body of a function declaration after its parameter list. */
function functionBody(code, paramClose) {
  const open = bodyBrace(code, paramClose + 1);
  if (open === -1) return null;
  const close = matching(code, open, '{', '}');
  return close === -1 ? null : { start: open + 1, end: close };
}

/** Body range after an arrow token: block `{...}` or parenthesised JSX. */
function arrowBody(code, arrowAt) {
  let i = arrowAt + 2;
  while (i < code.length && /\s/.test(code[i])) i++;
  if (code[i] === '{') {
    const close = matching(code, i, '{', '}');
    return close === -1 ? null : { start: i + 1, end: close };
  }
  if (code[i] === '(') {
    const close = matching(code, i, '(', ')');
    return close === -1 ? null : { start: i, end: close + 1 };
  }
  return null;
}

/** Body range of a block-bodied arrow component assigned at `rhsStart`. */
function arrowComponentBody(code, rhsStart) {
  let arrowAt = -1;
  if (code[rhsStart] === '(') {
    const close = matching(code, rhsStart, '(', ')');
    if (close === -1) return null;
    const window = code.slice(close + 1, Math.min(code.length, close + 300));
    const offset = topLevelArrow(window);
    if (offset === -1) return null;
    arrowAt = close + 1 + offset;
  } else {
    const match = /^[A-Za-z_$][\w$]*\s*=>/.exec(code.slice(rhsStart, rhsStart + 120));
    if (!match) return null;
    arrowAt = rhsStart + match[0].indexOf('=>');
  }
  return arrowBody(code, arrowAt);
}

/**
 * Same-file component declarations mapped to their body interior range.
 * Handles `function Name(...) {}` and block/parenthesised arrow components.
 */
export function componentBodies(code) {
  const bodies = new Map();
  const add = (name, body) => {
    if (name && body && !bodies.has(name)) bodies.set(name, body);
  };
  for (const match of code.matchAll(/\bfunction\s+([A-Z][\w$]*)\s*\(/g)) {
    const paramOpen = match.index + match[0].length - 1;
    const paramClose = matching(code, paramOpen, '(', ')');
    if (paramClose !== -1) add(match[1], functionBody(code, paramClose));
  }
  for (const match of code.matchAll(/\b(?:const|let|var)\s+([A-Z][\w$]*)\s*(?::[^=;\n]+)?=\s*/g)) {
    const name = match[1];
    const rhs = match.index + match[0].length;
    if (/^(?:React\.)?memo\s*\(/.test(code.slice(rhs, rhs + 40))) continue;
    if (/^function\b/.test(code.slice(rhs, rhs + 40))) {
      const sig = /^function\b[^(]*\(/.exec(code.slice(rhs));
      if (!sig) continue;
      const paramClose = matching(code, rhs + sig[0].length - 1, '(', ')');
      if (paramClose !== -1) add(name, functionBody(code, paramClose));
      continue;
    }
    if (code[rhs] === '(' || /^[A-Za-z_$][\w$]*\s*=>/.test(code.slice(rhs, rhs + 120))) {
      add(name, arrowComponentBody(code, rhs));
    }
  }
  return bodies;
}

/**
 * JSX-looking opening tags inside `range`. A tag immediately after an
 * identifier character (`Array<Foo>`, `useState<Foo>()`) is treated as a
 * TypeScript generic, not rendered JSX.
 */
export function tagsInRange(code, tags, range) {
  return tags.filter(
    (tag) =>
      tag.start >= range.start &&
      tag.end <= range.end &&
      !isWordChar(code[tag.start - 1]),
  );
}

/** End of a declaration initializer: `;` or newline at bracket depth 0. */
function initializerEnd(code, start, limit) {
  let depth = 0;
  for (let i = start; i < limit; i++) {
    const c = code[i];
    if (depth === 0 && (c === ';' || c === '\n')) return i;
    depth += bracketDelta(c);
  }
  return limit;
}

/**
 * Top-level `const`/`let`/`var` declarations inside a callback body whose
 * initializer is a derived collection allocation (`.filter()`, `.map()`,
 * `Object.values()`, `new Set()`, etc.).
 */
export function derivedDeclarations(code, start, end) {
  const out = [];
  let depth = 0;
  for (let i = start; i < end; i++) {
    const c = code[i];
    if (depth === 0 && (i === start || !isWordChar(code[i - 1]))) {
      const match = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+?)?\s*=\s*/.exec(
        code.slice(i, end),
      );
      if (match) {
        const initStart = i + match[0].length;
        const initEnd = initializerEnd(code, initStart, end);
        const kind = derivedKind(code.slice(initStart, initEnd));
        if (kind) out.push({ name: match[1], kind, line: lineOf(code, i) });
        i = initEnd;
        continue;
      }
    }
    depth += bracketDelta(c);
  }
  return out;
}
