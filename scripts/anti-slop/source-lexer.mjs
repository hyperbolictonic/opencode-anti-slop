/**
 * source-lexer.mjs — finds the parts of JS/TS/JSX source that are not code.
 *
 * Every gate judges stripped source, so a scanner that mistakes an apostrophe
 * in JSX copy (`<p>You don't</p>`) or a quote in a regex (`/['"]/`) for the
 * start of a string swallows the rest of the file and the gate passes on what
 * is left. Telling those apart needs context, not a wider regex: `/` and `<`
 * mean different things in expression position.
 *
 * It returns spans and never rewrites text; lib.mjs owns the two renderings.
 * This is a lexer, not a parser: invalid source degrades to one bad line.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

/** Keywords after which an expression (so a regex or JSX) may start. */
const EXPRESSION_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'instanceof', 'new',
  'delete', 'void', 'throw', 'yield', 'await', 'default',
]);

/** Previous-token marker for anything that ends an expression. */
const VALUE = 'value';
const WORD = /[\w$\u0080-\uffff]+/y;
const JSX_NAME = /[A-Za-z_$][\w$.:-]*/y;
const SPACE = /\s/;

/** True when the token after `prev` begins an expression, so `/` is a regex and `<` may be JSX. */
function startsExpression(prev) {
  if (prev === '' || EXPRESSION_KEYWORDS.has(prev)) return true;
  return prev !== VALUE && !/^[\w$\u0080-\uffff)\]}]/.test(prev);
}

const matchAt = (re, src, i) => {
  re.lastIndex = i;
  return re.exec(src)?.[0] ?? '';
};

const skipSpace = (src, i) => {
  let j = i;
  while (j < src.length && SPACE.test(src[j])) j++;
  return j;
};

/** End of a quoted JS string. A raw newline ends it: that is a stray quote, not a string. */
function stringEnd(src, start) {
  let i = start + 1;
  while (i < src.length && src[i] !== '\n') {
    if (src[i] === src[start]) return i + 1;
    if (src[i] === '\\') i += src.startsWith('\r\n', i + 1) ? 3 : 2;
    else i++;
  }
  return Math.min(i, src.length);
}

/** End of a regex literal including flags, or -1 when the `/` is a division. */
function regexEnd(src, start) {
  let inClass = false;
  for (let i = start + 1; i < src.length && src[i] !== '\n'; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '[') inClass = true;
    else if (src[i] === ']') inClass = false;
    else if (src[i] === '/' && !inClass) return i + 1 + matchAt(/[a-z]*/y, src, i + 1).length;
  }
  return -1;
}

/** Skip explicit type arguments (`<List<Item> />`) at `i`; returns `i` when there are none. */
function typeArgumentsEnd(src, i) {
  if (src[i] !== '<') return i;
  let depth = 0;
  for (let j = i; j < src.length && src[j] !== ';'; j++) {
    if (src[j] === '<') depth++;
    else if (src[j] === '>' && src[j - 1] !== '=' && --depth === 0) return j + 1;
  }
  return i;
}

/** Comment span at `i`, or null. */
function commentAt(src, i) {
  if (src[i] !== '/') return null;
  const close = src[i + 1] === '/' ? '\n' : src[i + 1] === '*' ? '*/' : null;
  if (!close) return null;
  const at = src.indexOf(close, i + 2);
  if (at === -1) return { kind: 'comment', start: i, end: src.length };
  return { kind: 'comment', start: i, end: close === '\n' ? at : at + 2 };
}

/** One pass over a file. `jsx` remembers each attempt, so backtracking stays linear per `<`. */
class Lexer {
  #src;
  #jsx = new Map();

  constructor(src) {
    this.#src = src;
  }

  /**
   * Scan code from `start`. Inside braces (`inBraces`) it stops after the
   * matching `}` and returns null when there is none.
   */
  code(start, inBraces = false) {
    const src = this.#src;
    const spans = [];
    let depth = 0;
    let prev = '';
    let i = start;
    while (i < src.length) {
      const c = src[i];
      if (SPACE.test(c)) {
        i++;
        continue;
      }
      const token = this.#literal(i, prev);
      if (token) {
        spans.push(...token.spans);
        prev = token.isComment ? prev : VALUE;
        i = token.end;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}' && depth-- === 0 && inBraces) return { end: i + 1, spans };
      const next = this.#plain(i, prev);
      prev = next.prev;
      i = next.end;
    }
    return inBraces ? null : { end: i, spans };
  }

  /** A comment, string, template, regex or JSX element at `i`, or null for plain code. */
  #literal(i, prev) {
    const src = this.#src;
    const comment = commentAt(src, i);
    if (comment) return { end: comment.end, spans: [comment], isComment: true };
    const single = (kind, end) => ({ end, spans: [{ kind, start: i, end }] });
    const c = src[i];
    if (c === '"' || c === "'") return single('string', stringEnd(src, i));
    if (c === '`') return single('string', this.#templateEnd(i));
    if (c === '/' && (prev === '}' || startsExpression(prev))) {
      const end = regexEnd(src, i);
      return end === -1 ? null : single('string', end);
    }
    return c === '<' && startsExpression(prev) ? this.#element(i) : null;
  }

  /** Consume one word or punctuator and report what it means for the next token. */
  #plain(i, prev) {
    const src = this.#src;
    const word = matchAt(WORD, src, i);
    if (word) return { end: i + word.length, prev: prev === '.' ? VALUE : word };
    const c = src[i];
    if ((c === '+' || c === '-') && src[i + 1] === c) return { end: i + 2, prev: VALUE };
    // `a! / 2`: a postfix non-null assertion leaves the value a value.
    const postfix = c === '!' && src[i + 1] !== '=' && !startsExpression(prev);
    return { end: i + 1, prev: postfix ? prev : c };
  }

  #templateEnd(start) {
    const src = this.#src;
    let i = start + 1;
    while (i < src.length) {
      if (src[i] === '`') return i + 1;
      if (src[i] === '\\') i += 2;
      else if (src.startsWith('${', i)) i = this.code(i + 2, true)?.end ?? src.length;
      else i++;
    }
    return src.length;
  }

  /** JSX element at `start`, or null when the `<` is a generic, a cast or a comparison. */
  #element(start) {
    if (!this.#jsx.has(start)) this.#jsx.set(start, this.#readElement(start));
    return this.#jsx.get(start);
  }

  #readElement(start) {
    const src = this.#src;
    const name = matchAt(JSX_NAME, src, start + 1);
    if (!name && src[start + 1] !== '>') return null;
    const open = this.#attributes(typeArgumentsEnd(src, start + 1 + name.length));
    if (!open || open.selfClosed) return open;
    const children = this.#children(open.end, name);
    return children && { end: children.end, spans: [...open.spans, ...children.spans] };
  }

  /** Attributes up to and including the `>` or `/>`. */
  #attributes(start) {
    const src = this.#src;
    const spans = [];
    let i = skipSpace(src, start);
    while (i < src.length) {
      const c = src[i];
      if (c === '>') return { end: i + 1, spans };
      if (src.startsWith('/>', i)) return { end: i + 2, spans, selfClosed: true };
      const part = this.#attributePart(i);
      if (!part) return null;
      spans.push(...part.spans);
      i = skipSpace(src, part.end);
    }
    return null;
  }

  #attributePart(i) {
    const src = this.#src;
    const c = src[i];
    const comment = commentAt(src, i);
    if (comment) return { end: comment.end, spans: [comment] };
    if (c === '{') return this.code(i + 1, true);
    if (c === '<') return this.#element(i);
    if (c === '"' || c === "'") {
      // JSX attribute strings may span lines and have no escapes.
      const close = src.indexOf(c, i + 1);
      return close === -1 ? null : { end: close + 1, spans: [{ kind: 'string', start: i, end: close + 1 }] };
    }
    const name = c === '=' ? c : matchAt(JSX_NAME, src, i);
    return name ? { end: i + name.length, spans: [] } : null;
  }

  /** Children up to and including the closing tag for `name`. */
  #children(start, name) {
    const src = this.#src;
    const spans = [];
    let i = start;
    while (i < src.length) {
      const text = matchAt(/[^<>{}]*/y, src, i);
      if (text) spans.push({ kind: 'text', start: i, end: i + text.length });
      i += text.length;
      if (src.startsWith('</', i)) {
        const at = skipSpace(src, i + 2);
        const end = skipSpace(src, at + name.length);
        return src.startsWith(name, at) && src[end] === '>' ? { end: end + 1, spans } : null;
      }
      // A raw `>` or `}` is invalid JSX text, which is how a generic arrow is told apart.
      const child = src[i] === '{' ? this.code(i + 1, true) : src[i] === '<' ? this.#element(i) : null;
      if (!child) return null;
      spans.push(...child.spans);
      i = child.end;
    }
    return null;
  }
}

/**
 * Locate comments, string-like literals and JSX text in JS/TS/JSX source; use
 * before judging structure. Returns ordered, non-overlapping
 * `{ kind: 'comment' | 'string' | 'text', start, end }` spans, where `string`
 * covers quotes, templates and regex literals.
 */
export function nonCodeSpans(src) {
  return new Lexer(src).code(0).spans;
}
