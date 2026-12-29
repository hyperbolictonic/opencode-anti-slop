/**
 * Tests for the React churn gate: the five rules (positive and allowed forms),
 * JSX-text safety, warn/error/off severities, baseline semantics, summary
 * alignment, arming states and the inert-scan contract.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { detect, RULES } from './react-churn.mjs';
import { classifyGate, parseArming } from './arming.mjs';

const GATE = fileURLToPath(new URL('./check-react-churn.mjs', import.meta.url));
const ids = (source, fileName = 'file.tsx') => detect(source, fileName).map((finding) => finding.rule);

test('rule table: five rules with unique ids and summaries', () => {
  assert.equal(RULES.length, 5);
  assert.equal(new Set(RULES.map((rule) => rule.id)).size, 5);
  for (const rule of RULES) assert.ok(rule.summary.length > 10, `${rule.id} needs a summary`);
  assert.ok(
    RULES.some((rule) => rule.id.length > 22),
    'the test fixture should exercise the summary width beyond the 22-char default',
  );
});

test('react.fresh-store-selector: fresh arrays, objects and fallbacks fail; safe forms pass', () => {
  const bad = [
    'const items = useAppStore((s) => s.items.filter((x) => x.ok));',
    'const view = useStore((state) => ({ count: state.count }));',
    'const turns = useAppStore((state) => state.turns[id] ?? []);',
    'const names = useSelector((state) => { const all = state.items; return all.map((x) => x.id); });',
  ];
  for (const source of bad) assert.deepEqual(ids(source), ['react.fresh-store-selector'], source);

  const good = [
    'const items = useStore((s) => s.items);',
    'const one = useStore((s) => s.items.find((x) => x.id === id));',
    'const count = useStore((s) => s.items.filter((x) => x.ok).length);',
    'const joined = useStore((s) => s.items.filter((x) => x.ok).join(","));',
    'const ok = useSelector((state) => state.items.some((x) => x.ok));',
    'const items = useStore(useShallow((s) => s.items.filter((x) => x.ok)));',
  ];
  for (const source of good) assert.deepEqual(ids(source), [], source);
});

test('react.context-inline-value: inline objects, arrays and callbacks fail; memoized values pass', () => {
  const bad = [
    'const a = <ThemeContext.Provider value={{ theme, setTheme }}><App /></ThemeContext.Provider>;',
    'const a = <Ctx.Provider value={[count, setCount]} />;',
    'const a = <Ctx.Provider value={() => setOpen(true)} />;',
    'const a = <ThemeContext value={{ theme }} />;',
  ];
  for (const source of bad) assert.deepEqual(ids(source), ['react.context-inline-value'], source);

  const good = [
    'const a = <Ctx.Provider value={contextValue} />;',
    'const a = <Ctx.Provider value={useMemo(() => ({ a }), [a])} />;',
    'const a = <Ctx.Provider value="light" />;',
  ];
  for (const source of good) assert.deepEqual(ids(source), [], source);
});

test('react.memo-inline-prop: inline props on same-file memo children fail', () => {
  const source = [
    'const Row = memo(function Row({ item, onOpen }) {',
    '  return <div onClick={() => onOpen(item)}>{item.name}</div>;',
    '});',
    'export function List({ items }) {',
    '  return <>{items.map((item) => <Row key={item.id} item={item} onOpen={() => open(item)} style={{ color: "red" }} />)}</>;',
    '}',
  ].join('\n');
  const found = detect(source, 'List.tsx').filter((f) => f.rule === 'react.memo-inline-prop');
  assert.equal(found.length, 2);
  assert.match(found[0].message, /`onOpen`/);
  assert.match(found[1].message, /`style`/);
  assert.equal(found[0].line, 5);
});

test('react.memo-inline-prop: imported memo components are outside the same-file scope', () => {
  const source = [
    "import { MemoRow } from './row';",
    'export const X = () => <MemoRow onClick={() => go()} style={{}} />;',
  ].join('\n');
  assert.deepEqual(ids(source), []);
});

test('react.unstable-effect-dep: inline fresh dependencies fail; primitives and empty arrays pass', () => {
  const bad = [
    'useEffect(() => subscribe(id), [items.filter((x) => x.ok)]);',
    'useEffect(run, [{ id }]);',
    'useEffect(run, [() => load(id)]);',
    'useLayoutEffect(run, [items.map((x) => x.id)]);',
  ];
  for (const source of bad) {
    assert.deepEqual(ids(source), ['react.unstable-effect-dep'], source);
  }
  const good = [
    'useEffect(run, [id, items]);',
    'useEffect(run, []);',
    'useLayoutEffect(run, [config.items.length]);',
    'useEffect(() => setOpen(open), [open]);',
  ];
  for (const source of good) assert.deepEqual(ids(source), [], source);
});

test('react.derived-collection-chain: two-step chains in JSX files are advisory candidates', () => {
  const source = [
    'export function List({ items }) {',
    '  const rows = items.filter((x) => x.ok).map((x) => x.name);',
    '  return <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;',
    '}',
  ].join('\n');
  assert.deepEqual(ids(source), ['react.derived-collection-chain']);
  assert.deepEqual(ids(source, 'hooks.ts'), [], 'the chain rule is for JSX files');
  assert.deepEqual(
    ids('const rows = useMemo(() => items.filter((x) => x.ok).map((x) => x.name), [items]);'),
    [],
  );
  assert.deepEqual(ids('const rows = items.map((x) => x.name);'), [], 'one transform is not a chain');
});

test('JSX text with apostrophes, quoted words and URLs does not desynchronise the scanner', () => {
  const source = [
    'export function Screen() {',
    '  return (',
    '    <div>',
    '      <p>Don\'t follow https://example.com or "quoted" text</p>',
    '      <Ctx.Provider value={{ open: true }}><Child /></Ctx.Provider>',
    '    </div>',
    '  );',
    '}',
  ].join('\n');
  assert.deepEqual(ids(source), ['react.context-inline-value']);
  assert.equal(detect(source)[0].line, 5);
});

test('comments and quoted strings do not create findings', () => {
  const source = [
    "// useStore((s) => s.items.filter((x) => x.ok))",
    'const text = "useStore((s) => s.items.filter((x) => x.ok))";',
    'export const nothing = text;',
  ].join('\n');
  assert.deepEqual(ids(source), []);
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-churn-'));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function run(root, args = []) {
  return spawnSync(process.execPath, [GATE, ...args], { cwd: root, encoding: 'utf8' });
}

function writeConfig(root, config) {
  writeFileSync(path.join(root, 'anti-slop.config.json'), JSON.stringify(config));
}

test('CLI: warnings exit 0, error rules exit 1, --report-only exits 0', () => {
  const root = fixture({ 'src/a.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n' });
  try {
    const warn = run(root);
    assert.equal(warn.status, 0, warn.stderr);
    assert.match(warn.stdout, /react\.fresh-store-selector/);
    assert.match(warn.stdout, /Warnings do not fail/);

    writeConfig(root, { reactChurn: { rules: { 'react.fresh-store-selector': 'error' } } });
    const fail = run(root);
    assert.equal(fail.status, 1, fail.stderr);
    assert.equal(run(root, ['--report-only']).status, 0);

    writeConfig(root, { reactChurn: { rules: { 'react.fresh-store-selector': 'off' } } });
    const off = run(root);
    assert.equal(off.status, 0, off.stderr);
    assert.doesNotMatch(off.stdout, /warn\s+react\.fresh-store-selector/);
    assert.match(off.stdout, /\[ok\] 0 React churn finding/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: config typos warn on stderr and a config without reactChurn is quiet', () => {
  const root = fixture({ 'src/a.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n' });
  try {
    writeConfig(root, { uiGuidelines: { rules: {} } });
    const quiet = run(root);
    assert.equal(quiet.status, 0, quiet.stderr);
    assert.doesNotMatch(quiet.stderr, /unknown|reactChurn/);

    writeConfig(root, { reactChurn: { rules: { 'react.no-such-rule': 'error' } } });
    const typo = run(root);
    assert.equal(typo.status, 0, typo.stderr);
    assert.match(typo.stderr, /reactChurn\.rules: unknown rule id\(s\): react\.no-such-rule/);

    writeConfig(root, { reactChurn: { rules: { 'react.fresh-store-selector': 'Error' } } });
    const bad = run(root);
    assert.equal(bad.status, 0, bad.stderr);
    assert.match(bad.stderr, /severity must be "warn", "error" or "off"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --list prints every rule id', () => {
  const root = fixture({ 'src/a.tsx': 'export const a = 1;\n' });
  try {
    const list = run(root, ['--list']);
    assert.equal(list.status, 0, list.stderr);
    for (const rule of RULES) assert.match(list.stdout, new RegExp(rule.id.replace(/\./g, '\\.')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --summary aligns long rule ids and says how many rows it hid', () => {
  const root = fixture({
    'src/a.tsx': [
      'export function A({ items }) {',
      '  const rows = items.filter((x) => x.ok).map((x) => x.name);',
      '  return <Ctx.Provider value={{ rows }}><Ctx.Provider value={{ rows }} /></Ctx.Provider>;',
      '}',
    ].join('\n'),
  });
  try {
    const report = run(root, ['--summary']);
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /react\.derived-collection-chain\s+1\s+first a\.tsx:2/);
    assert.match(report.stdout, /react\.context-inline-value\s+2\s+first a\.tsx:3/);
    assert.match(report.stdout, /1 row\(s\) hidden/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: all-warn baseline records an empty section; promoted error rules ratchet', () => {
  const warnRoot = fixture({ 'src/a.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n' });
  try {
    assert.equal(run(warnRoot, ['--update-baseline']).status, 0);
    const baseline = JSON.parse(readFileSync(path.join(warnRoot, 'anti-slop.baseline.json'), 'utf8'));
    assert.deepEqual(baseline.reactChurn.files, {}, 'warnings are not debt and must not be baselined');
  } finally {
    rmSync(warnRoot, { recursive: true, force: true });
  }

  const errorRoot = fixture({
    'src/a.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n',
  });
  try {
    writeConfig(errorRoot, { reactChurn: { rules: { 'react.fresh-store-selector': 'error' } } });
    assert.equal(run(errorRoot, ['--update-baseline']).status, 0);
    const baseline = JSON.parse(readFileSync(path.join(errorRoot, 'anti-slop.baseline.json'), 'utf8'));
    assert.equal(baseline.reactChurn.files['a.tsx'], 1);
    assert.equal(run(errorRoot).status, 0, 'baselined errors do not fail');

    writeFileSync(path.join(errorRoot, 'src/b.tsx'), 'const y = useStore((s) => s.items.filter((i) => i.ok));\n');
    assert.equal(run(errorRoot).status, 1, 'new error debt fails even with a baseline');
  } finally {
    rmSync(errorRoot, { recursive: true, force: true });
  }
});

test('CLI: ignorePaths exempts files and reports the exemption', () => {
  const root = fixture({
    'src/app/panel.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n',
    'src/vendor/widget.tsx': 'const y = useStore((s) => s.items.filter((i) => i.ok));\n',
  });
  try {
    writeConfig(root, { reactChurn: { ignorePaths: ['vendor/**'] } });
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Ignoring 1 file\(s\) matching reactChurn\.ignorePaths \(vendor\/\*\*\)/);
    assert.match(result.stdout, /app\/panel\.tsx/);
    assert.doesNotMatch(result.stdout, /vendor\/widget\.tsx/);
    assert.match(result.stdout, /in 1 file\(s\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('arming: missing src and zero-file src are inert, all-warn is report-only, error is armed', () => {
  const missing = fixture({ 'README.md': 'no react here\n' });
  try {
    const result = run(missing);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[inert\]/);
    assert.match(result.stdout, /reactChurn\.src/);
    assert.deepEqual(parseArming(result.stdout), { state: 'inert', reason: 'no-sources', scanned: 0 });
    assert.equal(classifyGate({ stdout: result.stdout, stderr: result.stderr, status: 0 }).state, 'inert');
  } finally {
    rmSync(missing, { recursive: true, force: true });
  }

  const empty = fixture({ 'src/notes.md': 'not source\n' });
  try {
    const result = run(empty);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(parseArming(result.stdout), { state: 'inert', reason: 'no-files', scanned: 0 });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }

  const root = fixture({ 'src/a.tsx': 'const x = useStore((s) => s.items.filter((i) => i.ok));\n' });
  try {
    const warn = run(root);
    assert.deepEqual(parseArming(warn.stdout), { state: 'report-only', reason: 'all-warn', scanned: 1 });
    assert.equal(classifyGate({ stdout: warn.stdout, stderr: warn.stderr, status: 0 }).state, 'report-only');

    writeConfig(root, { reactChurn: { rules: { 'react.fresh-store-selector': 'error' } } });
    const fail = run(root);
    assert.equal(fail.status, 1, fail.stderr);
    assert.deepEqual(parseArming(fail.stdout), { state: 'armed', scanned: 1 });
    assert.equal(classifyGate({ stdout: fail.stdout, stderr: fail.stderr, status: 1 }).state, 'armed');

    const forced = run(root, ['--report-only']);
    assert.equal(forced.status, 0);
    assert.deepEqual(parseArming(forced.stdout), { state: 'report-only', reason: 'flag', scanned: 1 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
