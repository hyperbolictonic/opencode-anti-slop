/**
 * Tests for the React churn gate: the seven rules (positive and allowed
 * forms), JSX-text safety, warn/error/off severities, baseline semantics,
 * summary alignment, arming states and the inert-scan contract.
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
const ids = (source, fileName = 'file.tsx', options = {}) =>
  detect(source, fileName, options).map((finding) => finding.rule);

test('rule table: seven rules with unique ids and summaries', () => {
  assert.equal(RULES.length, 7);
  assert.equal(new Set(RULES.map((rule) => rule.id)).size, 7);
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
    'const first = useStore((s) => s.items.filter((x) => x.ok)[0]);',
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

test('react.memo-inline-prop: a custom second-argument comparator is skipped', () => {
  const source = [
    'const Feed = memo(',
    '  function Feed({ surfaces }) {',
    '    return <ul>{surfaces.map((surface) => <li key={surface.id}>{surface.id}</li>)}</ul>;',
    '  },',
    '  (previous, next) => shallow(previous.surfaces, next.surfaces),',
    ');',
    'export function Screen({ surfaces }) {',
    '  return <Feed surfaces={surfaces.filter((surface) => !surface.hidden)} />;',
    '}',
  ].join('\n');
  assert.deepEqual(ids(source), []);
  const defaultCompare = source.replace(
    ',\n  (previous, next) => shallow(previous.surfaces, next.surfaces)',
    '',
  );
  assert.deepEqual(ids(defaultCompare), ['react.memo-inline-prop']);
});

test('react.unmemoized-heavy-list: heavy non-memo rows fail; memo, light and configured cases work', () => {
  const heavyRow = [
    'function HeavyRow({ item }) {',
    '  return (',
    '    <Fragment>',
    '      <RowHeader item={item} />',
    '      <RowBody item={item}>',
    '        <RowActions item={item} />',
    '        <RowFooter item={item} />',
    '      </RowBody>',
    '    </Fragment>',
    '  );',
    '}',
    'export function List({ items }) {',
    '  return <>{items.map((item) => <HeavyRow key={item.id} item={item} />)}</>;',
    '}',
  ].join('\n');
  assert.deepEqual(ids(heavyRow), ['react.unmemoized-heavy-list']);
  const heavy = detect(heavyRow, 'List.tsx')[0];
  assert.match(heavy.message, /`items\.map` renders non-memo component `HeavyRow` \(5 JSX tags\)/);
  assert.equal(heavy.line, 13);

  const noSpaceArrow = heavyRow
    .replace('function HeavyRow({ item }) {', 'const HeavyRow = (props)=>{')
    .replace('\n}\nexport function List', '\n};\nexport function List');
  assert.deepEqual(ids(noSpaceArrow), ['react.unmemoized-heavy-list'], 'arrow at index 0 of the window');

  const memoRow = heavyRow
    .replace('function HeavyRow(', 'const HeavyRow = memo(function HeavyRow(')
    .replace('\n}\nexport function List', '\n});\nexport function List');
  assert.deepEqual(ids(memoRow), []);

  const lightRow = [
    'function LightRow({ item }) { return <li>{item.name}</li>; }',
    'export function List({ items }) { return <>{items.map((item) => <LightRow key={item.id} item={item} />)}</>; }',
  ].join('\n');
  assert.deepEqual(ids(lightRow), []);

  const known = 'export const L = ({ rows }) => <>{rows.map((row) => <Markdown key={row.id} row={row} />)}</>;';
  assert.deepEqual(ids(known), ['react.unmemoized-heavy-list']);
  assert.deepEqual(ids(known, 'file.tsx', { heavyComponents: ['Markdown'] }), ['react.unmemoized-heavy-list']);
  const configured = known.replace('Markdown', 'ExpensiveChart');
  assert.deepEqual(ids(configured), []);
  assert.deepEqual(ids(configured, 'file.tsx', { heavyComponents: ['ExpensiveChart'] }), [
    'react.unmemoized-heavy-list',
  ]);
});

test('react.derived-list-props: per-row derived allocations fail unless hoisted or comparator-absorbed', () => {
  const source = [
    'function Row({ item, related }) { return <li>{item.name}{related.length}</li>; }',
    'export function List({ items, all }) {',
    '  return (',
    '    <>',
    '      {items.map((item) => {',
    '        const related = all.filter((x) => x.itemId === item.id);',
    '        return <Row key={item.id} item={item} related={related} />;',
    '      })}',
    '      {items.map((item) => <Row key={`inline-${item.id}`} item={item} related={all.filter((x) => x.itemId === item.id)} />)}',
    '    </>',
    '  );',
    '}',
  ].join('\n');
  const found = detect(source, 'List.tsx').filter((f) => f.rule === 'react.derived-list-props');
  assert.equal(found.length, 2);
  assert.equal(found[0].line, 6);
  assert.match(found[0].message, /`related` derives a fresh `filter\(\)` inside `items\.map`/);
  assert.equal(found[1].line, 9);
  assert.match(found[1].message, /inline `filter\(\)` prop `related` on `Row`/);

  const absorbed = [
    'const Group = memo(',
    '  function Group({ leading }) { return <div>{leading.length}</div>; },',
    '  (previous, next) => shallow(previous.leading, next.leading),',
    ');',
    'export function List({ groups, surfaces }) {',
    '  const placed = new Set();',
    '  return <>{groups.map((group) => {',
    '    const leading = surfaces.filter((surface) => !placed.has(surface.id));',
    '    return <Group key={group.id} leading={leading} />;',
    '  })}</>;',
    '}',
  ].join('\n');
  assert.deepEqual(ids(absorbed), []);

  const hoisted = [
    'function Row({ item, related }) { return <li>{related.length}</li>; }',
    'export function List({ items, related }) {',
    '  return <>{items.map((item) => <Row key={item.id} item={item} related={related} />)}</>;',
    '}',
  ].join('\n');
  assert.deepEqual(ids(hoisted), []);
});

test('Agent_ transcript regression fixture: pre-fix list is reported; memo boundaries clear it', () => {
  const preFix = [
    'function TranscriptGroup({ group, leading }) {',
    '  return (',
    '    <Fragment>',
    '      <FeedSurfaceItems surfaces={leading} />',
    '      <MessageScrollerItem messageId={group.id}>',
    '        <CompactionEntry entry={group.entry} />',
    '        <TurnView turns={group.turns} />',
    '      </MessageScrollerItem>',
    '    </Fragment>',
    '  );',
    '}',
    'function TranscriptItems({ groups, surfaces }) {',
    '  const placed = new Set();',
    '  return (',
    '    <>',
    '      {groups.map((group) => {',
    '        const leading = surfaces.filter((surface) => !placed.has(surface.id));',
    '        return <TranscriptGroup key={group.id} group={group} leading={leading} />;',
    '      })}',
    '      <FeedSurfaceItems surfaces={surfaces.filter((surface) => !placed.has(surface.id))} />',
    '    </>',
    '  );',
    '}',
  ].join('\n');
  const preRules = ids(preFix, 'transcript.tsx');
  assert.ok(preRules.includes('react.unmemoized-heavy-list'));
  assert.ok(preRules.includes('react.derived-list-props'));

  const fixed = [
    'const TranscriptGroup = memo(',
    '  function TranscriptGroup({ group, leading }) {',
    '    return (',
    '      <Fragment>',
    '        <FeedSurfaceItems surfaces={leading} />',
    '        <MessageScrollerItem messageId={group.id}>',
    '          <CompactionEntry entry={group.entry} />',
    '          <TurnView turns={group.turns} />',
    '        </MessageScrollerItem>',
    '      </Fragment>',
    '    );',
    '  },',
    '  (previous, next) => shallow(previous.leading, next.leading),',
    ');',
    'const FeedSurfaceItems = memo(',
    '  function FeedSurfaceItems({ surfaces }) { return <ul>{surfaces.map((surface) => <li key={surface.id}>{surface.id}</li>)}</ul>; },',
    '  (previous, next) => shallow(previous.surfaces, next.surfaces),',
    ');',
    'function TranscriptItems({ groups, surfaces }) {',
    '  const placed = new Set();',
    '  return (',
    '    <>',
    '      {groups.map((group) => {',
    '        const leading = surfaces.filter((surface) => !placed.has(surface.id));',
    '        return <TranscriptGroup key={group.id} group={group} leading={leading} />;',
    '      })}',
    '      <FeedSurfaceItems surfaces={surfaces.filter((surface) => !placed.has(surface.id))} />',
    '    </>',
    '  );',
    '}',
  ].join('\n');
  assert.deepEqual(ids(fixed, 'transcript.tsx'), []);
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

test('CLI: reactChurn.heavyComponents adds configured heavy component names', () => {
  const root = fixture({
    'src/a.tsx':
      'export const L = ({ rows }) => <>{rows.map((row) => <ExpensiveChart key={row.id} row={row} />)}</>;\n',
  });
  try {
    assert.doesNotMatch(run(root).stdout, /react\.unmemoized-heavy-list/);
    writeConfig(root, { reactChurn: { heavyComponents: ['ExpensiveChart'] } });
    const configured = run(root);
    assert.equal(configured.status, 0, configured.stderr);
    assert.match(configured.stdout, /react\.unmemoized-heavy-list/);
    assert.doesNotMatch(configured.stderr, /unknown key/);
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
