/**
 * Unit tests for the shared scanning helpers (lib.mjs). Zero dependencies —
 * runs with `node --test`. The jsdocBefore cases are regression tests for a
 * real failure: a `$`-anchored lazy regex attached the file's FIRST docblock
 * to every export, and the gate could not notice (it only required a non-null
 * first line). If you "simplify" jsdocBackfore back into a one-line regex,
 * these tests are the ones that will catch it.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  extractExports,
  isFunctionBody,
  isGenerated,
  jsdocBefore,
  lineOf,
  parseLimitExceptions,
  stripComments,
  stripNoise,
  tokenize,
  walk,
} from './lib.mjs';

// --- jsdocBefore -------------------------------------------------------------

test('jsdocBefore: attached block supplies its first line', () => {
  const src = '/** Formats dates for tables. */\nexport function f() {}';
  const idx = src.indexOf('export');
  assert.equal(jsdocBefore(src, idx), 'Formats dates for tables.');
});

test('jsdocBefore: multi-line block, first meaningful line wins', () => {
  const src = [
    '/**',
    ' * Renders the standard page shell.',
    ' * @param props - ignored',
    ' */',
    'export function f() {}',
  ].join('\n');
  const idx = src.indexOf('export');
  assert.equal(jsdocBefore(src, idx), 'Renders the standard page shell.');
});

test('jsdocBefore: one-line block must not leak its terminator', () => {
  const src = '/** doc */ export const x = 1';
  const idx = src.indexOf('export');
  const desc = jsdocBefore(src, idx);
  assert.ok(!desc.includes('*/'), `terminator leaked: ${desc}`);
});

test('jsdocBefore: nearest of several blocks wins (regression: first-block bug)', () => {
  const src = [
    '/** Module header. */',
    'export const a = 1;',
    '/** Second helper. */',
    'export const b = 2;',
  ].join('\n');
  const idxA = src.indexOf('export const a');
  const idxB = src.indexOf('export const b');
  assert.equal(jsdocBefore(src, idxA), 'Module header.');
  assert.equal(jsdocBefore(src, idxB), 'Second helper.');
});

test('jsdocBefore: code between block and export means undocumented', () => {
  const src = '/** Module header. */\nconst internal = 1;\nexport function f() {}';
  const idx = src.indexOf('export');
  assert.equal(jsdocBefore(src, idx), null);
});

test('jsdocBefore: blank lines between block and export are allowed', () => {
  const src = '/** Doc. */\n\n\nexport const x = 1';
  const idx = src.indexOf('export');
  assert.equal(jsdocBefore(src, idx), 'Doc.');
});

test('jsdocBefore: tag-only block is not a usage doc', () => {
  const src = '/** @internal */\nexport const x = 1';
  const idx = src.indexOf('export');
  assert.equal(jsdocBefore(src, idx), null);
});

test('jsdocBefore: a glob inside the doc does not break block detection', () => {
  // Regression: loadConfig documents `"src/domain/**"`; lastIndexOf('/**')
  // matched the glob and the index row became `" }] }`.
  const src = [
    '/**',
    ' * Reads the config.',
    ' * Example: { "from": "src/domain/**" }',
    ' */',
    'export const x = 1;',
  ].join('\n');
  assert.equal(jsdocBefore(src, src.indexOf('export')), 'Reads the config.');
});

test('jsdocBefore: no block at all -> null', () => {
  assert.equal(jsdocBefore('export const x = 1', 0), null);
});

// --- extractExports -----------------------------------------------------------

test('extractExports: classifies functions, consts, classes, types, default', () => {
  const src = [
    'export async function doThing() {}',
    'export const handler = () => 1;',
    'export const LIMIT = 3;',
    'export class Repo {}',
    'export type Shape = { a: number };',
    'export interface Person { id: number }',
    'export default config;',
  ].join('\n');
  const byName = new Map(extractExports(src).map((e) => [e.name, e]));
  assert.equal(byName.get('doThing').kind, 'function');
  assert.equal(byName.get('handler').kind, 'function');
  assert.equal(byName.get('LIMIT').kind, 'value');
  assert.equal(byName.get('Repo').kind, 'class');
  assert.equal(byName.get('Shape').kind, 'type');
  assert.equal(byName.get('Person').kind, 'type');
  assert.equal(byName.get('default').kind, 'default');
});

test('extractExports: attached docs flow through', () => {
  const src = '/** Doubles a value. */\nexport function double(x: number) { return x * 2; }';
  const [e] = extractExports(src);
  assert.equal(e.desc, 'Doubles a value.');
});

test('extractExports: re-exports are counted with aliases, from-clauses and docs', () => {
  const src = [
    '/** Rule table. */',
    'export { RULES };',
    '/** Severity. */',
    'export { ruleSeverity as severity };',
    '/** Rank. */',
    "export { rank } from './rank.mjs';",
  ].join('\n');
  const found = extractExports(src, { includeReExports: true });
  assert.deepEqual(found.map((e) => e.name).sort(), ['RULES', 'rank', 'severity']);
  assert.equal(found.find((e) => e.name === 'RULES').desc, 'Rule table.');
  assert.equal(found.find((e) => e.name === 'severity').desc, 'Severity.');
  assert.deepEqual(extractExports(src), [], 'modularity export budget ignores re-exports');
});

// --- stripNoise / tokenize / lineOf -------------------------------------------

test('stripNoise: removes comments, blanks strings, preserves newlines', () => {
  const src = [
    '// line comment',
    'const a = "two', // inside string newline
    'words";',
    '/* block',
    'comment */',
    'const b = 1;',
  ].join('\n');
  const out = stripNoise(src);
  assert.ok(!out.includes('line comment'));
  assert.ok(!out.includes('block'));
  assert.equal(out.split('\n').length, src.split('\n').length);
  assert.ok(out.includes('const b = 1;'));
});

test('tokenize: strings and numbers normalized, lines tracked', () => {
  const stripped = 'const msg = "hello";\nconst n = 42;';
  const tokens = tokenize(stripped);
  const values = tokens.map((t) => t.t);
  assert.deepEqual(values, ['const', 'msg', '=', '<str>', ';', 'const', 'n', '=', '<num>', ';']);
  const numLine = tokens.find((t) => t.t === '<num>').line;
  assert.equal(numLine, 2);
});

test('lineOf: char index to 1-based line', () => {
  const s = 'one\ntwo\nthree';
  assert.equal(lineOf(s, 0), 1);
  assert.equal(lineOf(s, 5), 2);
  assert.equal(lineOf(s, 9), 3);
});

// --- walk / isGenerated ---------------------------------------------------------

test('walk: skips excluded dirs, tests, generated files, and is OS-stable (sorted)', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-walk-'));
  try {
    mkdirSync(path.join(root, 'components'), { recursive: true });
    mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(path.join(root, 'dist'), { recursive: true });
    mkdirSync(path.join(root, 'aardvark'), { recursive: true });
    // Written deliberately out of alphabetical order: walk() must sort, or
    // generated indexes differ between filesystems (regression for #20).
    writeFileSync(path.join(root, 'components', 'Zebra.tsx'), 'export const Zebra = 1;');
    writeFileSync(path.join(root, 'components', 'Apple.tsx'), 'export const Apple = 1;');
    writeFileSync(path.join(root, 'zz.ts'), 'export const zz = 1;');
    writeFileSync(path.join(root, 'aardvark', 'first.ts'), 'export const first = 1;');
    writeFileSync(path.join(root, 'components', 'Card.test.tsx'), 'export const t = 1;');
    writeFileSync(path.join(root, 'components', 'util.test.mjs'), 'export const u = 1;');
    writeFileSync(path.join(root, 'payload-types.ts'), 'export type X = 1;');
    writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;');
    writeFileSync(path.join(root, 'dist', 'out.js'), 'export const o = 1;');

    const rels = walk(root, root).map((f) => f.rel);
    assert.deepEqual(rels, [
      'aardvark/first.ts',
      'components/Apple.tsx',
      'components/Zebra.tsx',
      'zz.ts',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('isGenerated: payload-types and next-env, nothing else', () => {
  assert.ok(isGenerated('payload-types.ts'));
  assert.ok(isGenerated('src/app/payload-types.ts'));
  assert.ok(isGenerated('next-env.d.ts'));
  assert.ok(!isGenerated('src/lib/dbs.ts'));
  assert.ok(!isGenerated('types.ts'));
});

// --- isFunctionBody ----------------------------------------------------------

/** Brace index that opens the body in `source` (the last `{`). */
const bodyBrace = (source) => source.lastIndexOf('{');

test('isFunctionBody: params, typed returns, generics and arrows', () => {
  assert.ok(isFunctionBody('name(a, b) {', bodyBrace('name(a, b) {')));
  assert.ok(isFunctionBody('public run(): Promise<void> {', bodyBrace('public run(): Promise<void> {')));
  assert.ok(isFunctionBody('function f<T>(x: T): T {', bodyBrace('function f<T>(x: T): T {')));
  assert.ok(isFunctionBody('const f = (x) => {', bodyBrace('const f = (x) => {')));
  assert.ok(isFunctionBody('get foo() {', bodyBrace('get foo() {')));
});

test('isFunctionBody: control flow, classes, literals and calls are not bodies', () => {
  assert.ok(!isFunctionBody('if (x) {', bodyBrace('if (x) {')));
  assert.ok(!isFunctionBody('for (const x of xs) {', bodyBrace('for (const x of xs) {')));
  assert.ok(!isFunctionBody('switch (x) {', bodyBrace('switch (x) {')));
  assert.ok(!isFunctionBody('class X {', bodyBrace('class X {')));
  assert.ok(!isFunctionBody('else {', bodyBrace('else {')));
  assert.ok(!isFunctionBody('const x = {', bodyBrace('const x = {')));
  assert.ok(!isFunctionBody('foo({', bodyBrace('foo({')));
  assert.ok(!isFunctionBody('const x = useMemo(() => ({', bodyBrace('const x = useMemo(() => ({')));
});

test('isFunctionBody: semicolon-free code does not leak a previous line into the head', () => {  // Regression from a real Payload collection: no semicolons, and the previous
  // line ends in `)`; `const X: CollectionConfig = {` was counted as a
  // 119-line function.
  const source = [
    "const canWrite: Access = ({ req }) => hasAnyRole(getCurrentUser(req), ['admin'])",
    '',
    'export const CarePlans: CollectionConfig = {',
  ].join('\n');
  assert.ok(!isFunctionBody(source, source.lastIndexOf('{')));
});

// --- parseLimitExceptions ----------------------------------------------------

test('parseLimitExceptions: values and reasons; malformed directives are reported', () => {
  const src = [
    '// anti-slop: file-lines 620 — generated parse table, one artifact',
    '  // anti-slop: class-methods 12 — Payload adapter, one method per hook',
    '// anti-slop: exports 30',
    'const note = "// anti-slop: exports 5 — a string, not a directive";',
  ].join('\n');
  const { exceptions, invalid } = parseLimitExceptions(src);
  assert.deepEqual(
    exceptions.map((e) => [e.limit, e.value, e.line]),
    [['file-lines', 620, 1], ['class-methods', 12, 2]],
  );
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].line, 3);
  assert.match(invalid[0].why, /reason/);
});

// --- quotes that are not strings ----------------------------------------------
// Regression: an unpaired apostrophe in JSX copy (or a quote in a regex) opened
// a "string" that swallowed the rest of the file, so every gate built on
// stripNoise judged an almost empty file and passed.

const QUOTE_CASES = [
  ['JSX text', "const a = <p>You don't</p>;\nfunction after() {}"],
  ['nested JSX text', "const a = (\n  <div className=\"x\">\n    <b>it's {n} o'clock</b> isn't\n  </div>\n);\nfunction after() {}"],
  ['JSX in an expression container', "const a = <ul>{xs.map((x) => <li key={x}>don't</li>)}</ul>;\nfunction after() {}"],
  ['JSX fragment and self-closing child', "const a = <>can't <br /> won't stop, don't</>;\nfunction after() {}"],
  ['JSX attribute string with a newline', "const a = <p title=\"it's\n  two lines\">x</p>;\nfunction after() {}"],
  ['JSX with type arguments', "const a = <List<Item> ref={r}>don't</List>;\nfunction after() {}"],
  ['URL in JSX text', "const a = <p>https://x.test don't</p>;\nfunction after() {}"],
  ['regex with a quote', "const q = /['\"]/g;\nfunction after() {}"],
  ['regex with a backtick', "const q = s.replace(/`/, '');\nfunction after() {}"],
  ['regex class holding a slash', "const q = /[/']/;\nfunction after() {}"],
  ['nested template literal', "const s = `a ${b ? `it's` : ``} c`;\nfunction after() {}"],
  ['division is not a regex', "const r = a / b; const t = 'x' / c;\nfunction after() {}"],
  ['division after a non-null assertion', "const r = a! / 2; // don't {\nfunction after() {}"],
  ['generic arrow is not JSX', "const id = <T>(x: T) => { return x; }; const s = \"it's\";\nfunction after() {}"],
  ['type assertion is not JSX', "const a = <Foo>bar; const s = 'x';\nfunction after() {}"],
];

test('stripNoise: a quote inside JSX text, a regex or a template never hides later code', () => {
  for (const [name, src] of QUOTE_CASES) {
    const out = stripNoise(src);
    assert.ok(out.includes('function after() {}'), `${name}: later code was swallowed\n${out}`);
    assert.doesNotMatch(out.replaceAll('""', ''), /['"`]/, `${name}: a stray quote survived`);
    assert.equal(out.split('\n').length, src.split('\n').length, `${name}: line count changed`);
  }
});

test('stripComments: keeps JSX text, regex and strings verbatim while dropping comments', () => {
  const src = "const a = <p>don't // stay</p>; // go\nconst q = /['\"]/; /* go */ const s = '// stay';";
  assert.equal(
    stripComments(src),
    "const a = <p>don't // stay</p>; \nconst q = /['\"]/;  const s = '// stay';",
  );
});

test('stripNoise: an unterminated quote costs one line, not the rest of the file', () => {
  assert.match(stripNoise("const a = 'oops\nfunction after() {}"), /function after\(\) \{\}/);
});

test('stripNoise: many generic arrows in nested braces stay fast', () => {
  const src = 'const f = <T>(x: T) => { g(<A>b); '.repeat(400) + '}'.repeat(400);
  const started = Date.now();
  stripNoise(src);
  assert.ok(Date.now() - started < 2000, 'JSX backtracking must not be exponential');
});

test('isFunctionBody: a brace on its own line and multi-line return types', () => {
  const last = (src) => isFunctionBody(src, src.lastIndexOf('{'));
  for (const src of [
    'function f(a: number)\n{',
    'function f(a: number): Promise<void>\n{',
    'const f = (a) =>\n{',
    'function f(a: number): {\n  x: number;\n} {',
    'async function f(): Promise<{\n  x: number;\n}> {',
  ]) assert.ok(last(src), `should be a function body: ${src}`);
  for (const src of [
    'if (x)\n{',
    'while (x)\n{',
    'class A extends B(C)\n{',
    'class A extends B(C) {',
    'const x: Config =\n{',
    'const y = a ? b(c) : d\ntry {',
    'type T = {\n  x: number;\n}\nclass X {',
  ]) assert.ok(!last(src), `should not be a function body: ${src}`);
});
