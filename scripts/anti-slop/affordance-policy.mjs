/**
 * affordance-policy.mjs
 *
 * Interaction signatures and per-repo policy for the affordance gate: what
 * counts as implementing a drag, split, tab strip, modal, menu or select,
 * configured vendored primitive imports, the vendored `ui/` exemption and the
 * optional controlOwners rule that pins one canonical owner per control.
 */

import { stripComments } from './lib.mjs';
import { matchesAnyGlob } from './cli.mjs';
import { parseImports } from './reuse-usage.mjs';

/** A role implemented as JSX (`role="dialog"`) or imperatively (`setAttribute`). */
function rolePattern(name) {
  return new RegExp(
    `role\\s*=\\s*["']${name}["']|setAttribute\\(\\s*["']role["']\\s*,\\s*["']${name}["']\\s*\\)`,
  );
}

/**
 * Interaction implementations worth owning once. Patterns match source, not
 * JSX usage. The select pattern matches a raw `<select` tag (not a `<Select>`
 * wrapper), ARIA combobox/listbox roles and `aria-haspopup="listbox"`; a
 * configured primitive import is added by signaturesIn().
 */
export const SIGNATURES = [
  {
    kind: 'pointer-drag',
    summary: 'drag a handle with the pointer',
    pattern: /setPointerCapture\s*\(/,
  },
  {
    kind: 'separator',
    summary: 'a resizable split',
    pattern: rolePattern('separator'),
  },
  {
    kind: 'tablist',
    summary: 'a tab strip',
    pattern: rolePattern('tablist'),
  },
  {
    kind: 'modal',
    summary: 'a modal surface',
    pattern: rolePattern('dialog'),
  },
  {
    kind: 'menu',
    summary: 'a menu',
    pattern: rolePattern('menu'),
  },
  {
    kind: 'select',
    summary: 'a select or combobox control',
    pattern:
      /<select(?=[\s/>])|createElement\(\s*["']select["']|role\s*=\s*["'](?:combobox|listbox)["']|setAttribute\(\s*["']role["']\s*,\s*["'](?:combobox|listbox)["']\s*\)|aria-haspopup\s*=\s*["']listbox["']|setAttribute\(\s*["']aria-haspopup["']\s*,\s*["']listbox["']\s*\)/,
  },
];

function normalizePath(value) {
  return String(value).replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Configured owners are repo-relative; implementations are scan-relative. */
function ownerMatches(file, owner) {
  const f = normalizePath(file);
  const o = normalizePath(owner);
  return f === o || o.endsWith(`/${f}`) || f.endsWith(`/${o}`);
}

/** True when a path lives in a vendored `ui/` directory (the primitive layer). */
export function vendoredUi(file) {
  return /(^|\/)ui\//.test(normalizePath(file));
}

/** Configured primitive import stems (e.g. `ui/select`) that implement select. */
export function configuredPrimitiveImports(cfg = {}) {
  const list = cfg?.primitiveImports;
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .map((entry) => normalizePath(entry.trim()).replace(/\.(?:[cm]?[jt]sx?)$/, ''));
}

function matchesPrimitiveImport(spec, patterns) {
  const normalized = normalizePath(spec).replace(/\.(?:[cm]?[jt]sx?)$/, '');
  return patterns.some((pattern) =>
    pattern.includes('*')
      ? matchesAnyGlob(normalized, [pattern])
      : normalized === pattern || normalized.endsWith(`/${pattern}`),
  );
}

/**
 * Signature kinds a file implements directly: source patterns plus imports of
 * configured primitive modules (an import counts as implementing the select
 * interaction, since the importer is a wrapper around the primitive). Comments
 * are stripped first, so a `setPointerCapture` mentioned in prose does not count.
 */
export function signaturesIn(source, cfg = {}) {
  const text = stripComments(source);
  const kinds = SIGNATURES.filter((signature) => signature.pattern.test(text)).map(
    (signature) => signature.kind,
  );
  const primitives = configuredPrimitiveImports(cfg);
  if (primitives.length > 0 && !kinds.includes('select')) {
    const imported = parseImports(text).some((entry) =>
      matchesPrimitiveImport(entry.spec, primitives),
    );
    if (imported) kinds.push('select');
  }
  return kinds;
}

/** Kinds implemented now but not at the base revision, for the reuse trigger. */
export function newSignatures(baseSource, currentSource, cfg = {}) {
  const before = new Set(signaturesIn(baseSource, cfg));
  return signaturesIn(currentSource, cfg).filter((kind) => !before.has(kind));
}

function kindForCapability(capability) {
  if (SIGNATURES.some((signature) => signature.kind === capability)) return capability;
  return capability.split('.').pop();
}

/** Configured `{ capability: ownerPath }` rules resolved to signature kinds. */
export function controlOwnerRules(cfg = {}) {
  const owners = cfg?.controlOwners;
  if (!owners || typeof owners !== 'object' || Array.isArray(owners)) return [];
  const rules = [];
  for (const [capability, owner] of Object.entries(owners)) {
    if (typeof owner !== 'string' || !owner.trim()) continue;
    const kind = kindForCapability(capability);
    if (!SIGNATURES.some((signature) => signature.kind === kind)) continue;
    rules.push({ capability, kind, owner: normalizePath(owner.trim()) });
  }
  return rules;
}

/** Loud warnings for malformed or unknown `affordances.controlOwners` entries. */
export function validateControlOwners(cfg = {}) {
  const owners = cfg?.controlOwners;
  if (owners === undefined) return [];
  if (!owners || typeof owners !== 'object' || Array.isArray(owners)) {
    return ['affordances.controlOwners must be an object mapping a capability to an owner path'];
  }
  const warnings = [];
  for (const [capability, owner] of Object.entries(owners)) {
    if (typeof owner !== 'string' || !owner.trim()) {
      warnings.push(`affordances.controlOwners["${capability}"] must be a non-empty owner path`);
      continue;
    }
    const kind = kindForCapability(capability);
    if (!SIGNATURES.some((signature) => signature.kind === kind)) {
      warnings.push(`affordances.controlOwners["${capability}"]: unknown interaction kind "${kind}"`);
    }
  }
  return warnings;
}

/**
 * Untagged implementations minus allowlisted paths, vendored `ui/` primitives
 * and kinds whose configured canonical owner is this file.
 */
export function untagged(undeclared, allow = [], cfg = {}) {
  const rules = controlOwnerRules(cfg);
  const out = [];
  for (const entry of undeclared) {
    if (vendoredUi(entry.file) || matchesAnyGlob(entry.file, allow ?? [])) continue;
    const owned = new Set(
      rules.filter((rule) => ownerMatches(entry.file, rule.owner)).map((rule) => rule.kind),
    );
    const kinds = entry.kinds.filter((kind) => !owned.has(kind));
    if (kinds.length > 0) out.push({ ...entry, kinds });
  }
  return out;
}

/** Files implementing a control kind that disagree with its configured canonical owner. */
export function ownerViolations(implementations, cfg = {}, allow = []) {
  const rules = controlOwnerRules(cfg);
  if (rules.length === 0) return [];
  const out = [];
  for (const rule of rules) {
    for (const entry of implementations) {
      if (!entry.kinds.includes(rule.kind)) continue;
      if (vendoredUi(entry.file) || matchesAnyGlob(entry.file, allow ?? [])) continue;
      if (ownerMatches(entry.file, rule.owner)) continue;
      out.push({
        capability: rule.capability,
        kind: rule.kind,
        owner: rule.owner,
        file: entry.file,
      });
    }
  }
  return out;
}
