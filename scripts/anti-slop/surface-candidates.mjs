/**
 * surface-candidates.mjs
 *
 * Advisory discovery of likely user-facing entry points for repos whose UI is
 * not JSX. A `.ts` renderer that returns HTML strings has no `*Dialog` export
 * for the surface gate to recognise, so the first adoption pass cannot start
 * from a name suffix. It starts from what the code does:
 *
 *   high  markup  — an export whose body writes a layout element (`<section`,
 *                   `<main`, `<dialog` in a string/template) or sets innerHTML /
 *                   insertAdjacentHTML. This is what actually renders UI.
 *   high  dialog  — an `.html` file with a real `<dialog>`, `role="dialog"` or
 *                   `aria-modal="true"`.
 *   low   name    — an export named `...Dialog|View|Pane|Sheet|Screen|Modal` in
 *                   a non-JSX file. A guess, printed last.
 *
 * Nothing here gates. The output is a list an author reviews, then tags the real
 * entry points with `@surface <capability> - <summary>` so the gate can enforce
 * one surface per capability.
 *
 * Zero dependencies.
 */

import { readFileSync } from 'node:fs';

import { stripComments, walk } from './lib.mjs';
import { scanDeclarations } from './surface-scan.mjs';

/** Extensions worth scanning. JSX is excluded: the gate's suffix detection
 * already covers it, and raw JSX markup would match the markup signal. */
export const CANDIDATE_EXT = ['.ts', '.js', '.mjs', '.cjs', '.html'];

/** Layout elements only — a stray `<span>` or `<a>` is not a screen. */
const MARKUP_RE = /<(?:div|section|dialog|form|main|nav|aside|header|footer|article)(?=[\s>/])/i;
const HTML_API_RE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/;
const DIALOG_HTML_RE = /<dialog\b|role\s*=\s*["']dialog["']|aria-modal\s*=\s*["']true["']/i;
const NAME_HINT_RE = /(Dialog|View|Pane|Sheet|Screen|Modal)$/;

/** First line matching a pattern, 1-based, or null. */
function lineOfMatch(lines, re) {
  const index = lines.findIndex((line) => re.test(line));
  return index === -1 ? null : index + 1;
}

/**
 * Candidates in one file. `declarations` comes from `scanDeclarations`, so the
 * body of an export runs from its own line to the next declaration.
 */
export function findCandidates(source, declarations, fileName = '') {
  const lines = source.split(/\r?\n/);
  if (/\.html?$/i.test(fileName)) {
    const line = lineOfMatch(lines, DIALOG_HTML_RE);
    return line === null
      ? []
      : [{ file: fileName, line, name: '<dialog>', signal: 'dialog', confidence: 'high' }];
  }
  if (/\.(tsx|jsx)$/i.test(fileName)) return [];

  return declarations.flatMap((decl, index) => {
    const end = declarations[index + 1]?.line ?? lines.length + 1;
    const body = stripComments(lines.slice(decl.line - 1, end - 1).join('\n'));
    if (MARKUP_RE.test(body) || HTML_API_RE.test(body)) {
      return [{ file: fileName, line: decl.line, name: decl.name, signal: 'markup', confidence: 'high' }];
    }
    if (NAME_HINT_RE.test(decl.name)) {
      return [{ file: fileName, line: decl.line, name: decl.name, signal: 'name', confidence: 'low' }];
    }
    return [];
  });
}

/** Every candidate under a scan root, with the number of files read. */
export function collectCandidates(srcAbs) {
  const files = walk(srcAbs, srcAbs, { extensions: CANDIDATE_EXT });
  const candidates = [];
  for (const file of files) {
    const source = readFileSync(file.full, 'utf8');
    candidates.push(...findCandidates(source, scanDeclarations(source), file.rel));
  }
  return { candidates, scanned: files.length };
}

/** Print the candidate list; high confidence first, then by path. */
export function printCandidates(candidates, scanned) {
  if (candidates.length === 0) {
    console.log(`(no surface candidates in ${scanned} file(s); nothing looks user-facing.)`);
    return;
  }
  const rank = { high: 0, low: 1 };
  const sorted = [...candidates].sort(
    (a, b) => rank[a.confidence] - rank[b.confidence] || a.file.localeCompare(b.file) || a.line - b.line,
  );
  console.log(
    `Surface candidates in ${scanned} file(s) — advisory. The gate reads only @surface/@primitive tags:\n`,
  );
  for (const entry of sorted) {
    console.log(
      `  ${entry.file}:${entry.line}  ${entry.name.padEnd(28)} ${entry.signal.padEnd(7)} ${entry.confidence}`,
    );
  }
  console.log(
    '\nTag the real entry points with `@surface <capability> - <summary>`; shared blocks\n' +
      'take `@primitive <reason>`. `markup`/`dialog` come from what the code renders,\n' +
      '`name` is a guess from the export name and needs a read before you trust it.',
  );
}
