/**
 * Unit tests for the affordance gate: tag parsing, interaction signatures,
 * duplicate ownership and the allowlist. Fixtures are temp trees.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SIGNATURES,
  collectAffordances,
  extractAffordances,
  findCollisions,
  newSignatures,
  ownerViolations,
  signaturesIn,
  untagged,
} from './check-affordances.mjs';

const GATE = fileURLToPath(new URL('./check-affordances.mjs', import.meta.url));
const run = (cwd, ...args) =>
  spawnSync(process.execPath, [GATE, ...args], { cwd, encoding: 'utf8' });

test('extractAffordances: capability, summary, line; malformed tags are ignored', () => {
  const source = [
    '/**',
    ' * Drag the edge of a column.',
    ' * @affordance column.edge - Resize a column and show or hide it. */',
    'export function ColumnHandle() {}',
    '// @affordance not-a-capability - missing dotted capability',
    '// @affordance column.edge',
  ].join('\n');
  const found = extractAffordances(source);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    capability: 'column.edge',
    summary: 'Resize a column and show or hide it.',
    line: 3,
  });
});

test('signaturesIn: implementations match, component usage and comments do not', () => {
  const impl = "el.setPointerCapture(event.pointerId); role=\"separator\";";
  assert.deepEqual(signaturesIn(impl).sort(), ['pointer-drag', 'separator']);

  // consuming a primitive is not implementing the interaction
  assert.deepEqual(signaturesIn('<Dialog open={open} />'), []);
  assert.deepEqual(signaturesIn('// setPointerCapture( is mentioned in prose'), []);
  assert.deepEqual(signaturesIn('/* role="separator" in a block comment */'), []);
});

test('signaturesIn: every declared signature has a kind and a summary', () => {
  for (const signature of SIGNATURES) {
    assert.match(signature.kind, /^[a-z][a-z0-9-]+$/);
    assert.ok(signature.summary.length > 0);
    assert.ok(signature.pattern instanceof RegExp);
  }
});

test('signaturesIn: select/combobox patterns match implementations, not wrapper usage', () => {
  assert.deepEqual(signaturesIn('return <select className="x" />;'), ['select']);
  assert.deepEqual(signaturesIn('<Select options={x} />'), []);
  assert.deepEqual(signaturesIn('<div role="combobox" aria-haspopup="listbox" />'), ['select']);
  assert.deepEqual(signaturesIn('el.setAttribute("role", "listbox");'), ['select']);
  assert.deepEqual(signaturesIn('return React.createElement("select");'), ['select']);
});

test('signaturesIn: configured primitive imports count as the select interaction', () => {
  const cfg = { primitiveImports: ['ui/select', 'ui/combobox'] };
  assert.deepEqual(signaturesIn("import { Select } from '@/components/ui/select';", cfg), ['select']);
  assert.deepEqual(signaturesIn("import { Combobox } from '../ui/combobox';", cfg), ['select']);
  assert.deepEqual(signaturesIn("import { Button } from '@/components/ui/button';", cfg), []);
  assert.deepEqual(signaturesIn("// import { Select } from '@/components/ui/select';", cfg), []);
  assert.deepEqual(signaturesIn("import { Select } from '@/components/ui/select';"), []);
  assert.deepEqual(
    signaturesIn("import { Select } from '@/components/ui/select';", { primitiveImports: ['**/ui/select'] }),
    ['select'],
  );
});

test('untagged and ownerViolations: vendored ui/ and configured canonical owner pass', () => {
  const cfg = {
    primitiveImports: ['ui/select'],
    controlOwners: { 'control.select': 'src/components/Select.tsx' },
  };
  const implementations = [
    { file: 'src/components/ui/select.tsx', kinds: ['select'] },
    { file: 'src/components/Select.tsx', kinds: ['select'] },
    { file: 'src/components/OtherSelect.tsx', kinds: ['select'] },
  ];
  assert.deepEqual(untagged(implementations, [], cfg), [
    { file: 'src/components/OtherSelect.tsx', kinds: ['select'] },
  ]);
  assert.deepEqual(ownerViolations(implementations, cfg, []), [
    {
      capability: 'control.select',
      kind: 'select',
      owner: 'src/components/Select.tsx',
      file: 'src/components/OtherSelect.tsx',
    },
  ]);
  assert.deepEqual(ownerViolations(implementations, {}, []), []);
  assert.deepEqual(untagged(implementations, ['src/components/OtherSelect.tsx'], cfg), []);
});

test('newSignatures: only the kinds the change introduced', () => {
  const before = 'el.setPointerCapture(id);';
  const after = 'el.setPointerCapture(id); el.setAttribute("role", "separator");';
  assert.deepEqual(newSignatures(before, after), ['separator']);
  assert.deepEqual(newSignatures(after, after), []);
  assert.deepEqual(newSignatures('', after).sort(), ['pointer-drag', 'separator']);
});

test('collectAffordances: owners, untagged implementations and scanned count', () => {
  const root = fixture({
    'src/handle.tsx': [
      '/**',
      ' * @affordance column.edge - Resize a column and show or hide it.',
      ' */',
      'export function ColumnHandle() { el.setPointerCapture(id); }',
    ].join('\n'),
    'src/loose-drag.ts': 'export const drag = (el) => el.setPointerCapture(1);\n',
    'src/plain.ts': 'export const x = 1;\n',
  });
  const found = collectAffordances(path.join(root, 'src'));
  assert.equal(found.scanned, 3);
  assert.deepEqual(found.owners.map((entry) => entry.capability), ['column.edge']);
  assert.deepEqual(found.undeclared, [{ file: 'loose-drag.ts', kinds: ['pointer-drag'] }]);
  rmSync(root, { recursive: true, force: true });
});

test('findCollisions: one owner per capability', () => {
  const owners = [
    { capability: 'column.edge', file: 'a.tsx', line: 1 },
    { capability: 'column.edge', file: 'b.tsx', line: 2 },
    { capability: 'chat.composer', file: 'c.tsx', line: 3 },
  ];
  const collisions = findCollisions(owners);
  assert.equal(collisions.length, 1);
  assert.equal(collisions[0].capability, 'column.edge');
  assert.deepEqual(collisions[0].claimants.map((entry) => entry.file), ['a.tsx', 'b.tsx']);
});

test('untagged: allowlisted paths are exempt', () => {
  const undeclared = [
    { file: 'src/vendor/handle.ts', kinds: ['pointer-drag'] },
    { file: 'src/app/handle.ts', kinds: ['separator'] },
  ];
  assert.deepEqual(untagged(undeclared, ['src/vendor/**']), [
    { file: 'src/app/handle.ts', kinds: ['separator'] },
  ]);
  assert.deepEqual(untagged(undeclared, []), undeclared);
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'antislop-affordances-'));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

test('CLI: --write generates the ledger, --list prints owners', () => {
  const root = fixture({
    'src/handle.tsx': [
      '/**',
      ' * @affordance column.edge - Resize a column and show or hide it.',
      ' */',
      'export function ColumnHandle() { el.setPointerCapture(id); }',
    ].join('\n'),
  });
  try {
    const write = run(root, '--src', 'src', '--write');
    assert.equal(write.status, 0, write.stderr);
    const ledger = readFileSync(path.join(root, 'docs', 'AFFORDANCES.md'), 'utf8');
    assert.match(ledger, /\| `column\.edge` \| `handle\.tsx` \| Resize a column/);

    const list = run(root, '--src', 'src', '--list');
    assert.equal(list.status, 0, list.stderr);
    assert.match(list.stdout, /column\.edge\thandle\.tsx:2\t/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --summary keeps the exit code and caps the finding list', () => {
  const files = {};
  for (let i = 0; i < 12; i++) {
    files[`src/loose${i}.ts`] = 'export const drag = (el) => el.setPointerCapture(1);\n';
  }
  const root = fixture(files);
  try {
    const plain = run(root, '--src', 'src');
    const summary = run(root, '--src', 'src', '--summary');
    assert.equal(plain.status, 1);
    assert.equal(summary.status, 1, 'a summary hides rows, never the failure');
    const combined = `${summary.stdout}\n${summary.stderr}`;
    assert.match(combined, /2 more finding\(s\) hidden - run without --summary/);
    const count = (result) => `${result.stdout}\n${result.stderr}`
      .split('\n').filter((line) => line.startsWith('Untagged interaction')).length;
    assert.equal(count(plain), 12);
    assert.equal(count(summary), 10);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: an untagged implementation fails, --report-only does not', () => {
  const root = fixture({
    'src/loose.ts': 'export const drag = (el) => el.setPointerCapture(1);\n',
  });
  try {
    const failed = run(root, '--src', 'src');
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Untagged interaction in loose\.ts: pointer-drag/);

    const reported = run(root, '--src', 'src', '--report-only');
    assert.equal(reported.status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --report-only with findings reports report-only, not silence', () => {
  const root = fixture({
    'src/loose.ts': 'export const drag = (el) => el.setPointerCapture(1);\n',
  });
  try {
    const reported = run(root, '--src', 'src', '--report-only');
    assert.equal(reported.status, 0);
    assert.match(reported.stdout, /\[arming\] \{"state":"report-only","reason":"flag","scanned":1\}/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --check verifies docs/AFFORDANCES.md and fails when missing or stale', () => {
  const root = fixture({
    'src/handle.tsx': [
      '/**',
      ' * @affordance column.edge - Resize a column and show or hide it.',
      ' */',
      'export function ColumnHandle() { el.setPointerCapture(id); }',
    ].join('\n'),
  });
  try {
    const missing = run(root, '--check');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /AFFORDANCES\.md is missing/);

    assert.equal(run(root, '--write').status, 0);
    const clean = run(root, '--check');
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /\[ok\] .*AFFORDANCES\.md matches \(1 owner\)/);

    writeFileSync(path.join(root, 'src', 'handle.tsx'), [
      '/**',
      ' * @affordance column.edge - A different summary now.',
      ' */',
      'export function ColumnHandle() { el.setPointerCapture(id); }',
    ].join('\n'));
    const stale = run(root, '--check');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /is stale: counts agree \(1 owner\)/);
    assert.match(stale.stderr, /--write/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: a raw select outside its declared owner fails; owner and vendored ui/ pass', () => {
  const root = fixture({
    'src/components/ui/select.tsx': 'export function Select() { return <select role="combobox" />; }\n',
    'src/components/Select.tsx': [
      '/**',
      ' * @affordance control.select - The one select wrapper.',
      ' */',
      'export function Select() { return <select><option>x</option></select>; }',
    ].join('\n'),
  });
  try {
    const clean = run(root, '--src', 'src');
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /\[ok\] Affordances owned once \(1 owner\(s\), 2 file\(s\) scanned\)/);

    writeFileSync(
      path.join(root, 'src', 'components', 'OtherSelect.tsx'),
      'export function OtherSelect() { return <select />; }\n',
    );
    const raw = run(root, '--src', 'src');
    assert.equal(raw.status, 1);
    assert.match(
      raw.stderr,
      /Untagged interaction in components\/OtherSelect\.tsx: select \(a select or combobox control\)/,
    );

    writeFileSync(
      path.join(root, 'src', 'components', 'OtherSelect.tsx'),
      [
        '/**',
        ' * @affordance control.select - A second wrapper.',
        ' */',
        'export function OtherSelect() { return <div role="combobox" />; }',
      ].join('\n'),
    );
    const dup = run(root, '--src', 'src');
    assert.equal(dup.status, 1);
    assert.match(dup.stderr, /Duplicate affordance "control\.select"/);
    assert.match(dup.stderr, /components\/Select\.tsx:2 declares it/);
    assert.match(dup.stderr, /components\/OtherSelect\.tsx:2 declares it/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: configured primitive imports and controlOwners reject other wrappers', () => {
  const root = fixture({
    'anti-slop.config.json': JSON.stringify({
      affordances: {
        primitiveImports: ['ui/select', 'ui/combobox'],
        controlOwners: { 'control.select': 'src/components/Select.tsx' },
      },
    }),
    'src/components/ui/select.tsx': 'export function Select() { return <div role="listbox" />; }\n',
    'src/components/Select.tsx': [
      '/**',
      ' * @affordance control.select - The one select wrapper.',
      ' */',
      "import { Select } from '@/components/ui/select';",
      'export function AppSelect() { return <Select />; }',
    ].join('\n'),
  });
  try {
    const clean = run(root, '--src', 'src');
    assert.equal(clean.status, 0, clean.stderr);

    writeFileSync(
      path.join(root, 'src', 'components', 'HeadlessWrapper.tsx'),
      "import { Select } from '@/components/ui/combobox';\n" +
        'export function HeadlessWrapper() { return <Select />; }\n',
    );
    const imported = run(root, '--src', 'src');
    assert.equal(imported.status, 1);
    assert.match(imported.stderr, /Control owner violation in components\/HeadlessWrapper\.tsx/);
    assert.match(imported.stderr, /owned by src\/components\/Select\.tsx/);

    writeFileSync(
      path.join(root, 'src', 'components', 'RawSelect.tsx'),
      '/** @affordance legacy.select - Old tag, not the canonical owner. */\n' +
        'export function RawSelect() { return <select />; }\n',
    );
    const raw = run(root, '--src', 'src');
    assert.equal(raw.status, 1);
    assert.match(raw.stderr, /Control owner violation in components\/RawSelect\.tsx/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: --write refuses to blank an existing ledger from an empty scan', () => {
  const root = fixture({
    'src/handle.tsx': [
      '/**',
      ' * @affordance column.edge - Resize a column and show or hide it.',
      ' */',
      'export function ColumnHandle() { el.setPointerCapture(id); }',
    ].join('\n'),
  });
  try {
    assert.equal(run(root, '--write').status, 0);
    mkdirSync(path.join(root, 'empty'), { recursive: true });

    const refused = run(root, '--src', 'empty', '--write');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /refusing to blank .*AFFORDANCES\.md/);
    assert.match(readFileSync(path.join(root, 'docs', 'AFFORDANCES.md'), 'utf8'), /column\.edge/);

    const forced = run(root, '--src', 'empty', '--write', '--force');
    assert.equal(forced.status, 0, forced.stderr);
    assert.doesNotMatch(readFileSync(path.join(root, 'docs', 'AFFORDANCES.md'), 'utf8'), /column\.edge/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
