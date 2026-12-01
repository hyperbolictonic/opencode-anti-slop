#!/usr/bin/env node
/**
 * check-ui-guidelines.mjs
 *
 * Deterministic UI checks lifted from the mechanically-decidable subset of the
 * Vercel Web Interface Guidelines. Rules are our own checks, not vendored prose.
 *
 * Upstream: https://github.com/vercel-labs/web-interface-guidelines (MIT,
 * (c) 2025 Vercel Labs), pinned at commit 434b7f9; the agent-skills snapshot's
 * `command.md` is pinned at its recorded SHA-256 d246b026... in docs/UI-REVIEW.md.
 *
 * Every rule defaults to `warn`; set a rule to `error` (fail) or `off` in
 * anti-slop.config.json `uiGuidelines.rules`. Baseline support makes adoption
 * possible without a cleanup PR: --update-baseline records current error counts.
 *
 * Zero dependencies, offline. A JSX parser is deliberately not used: targeted
 * tag scanning plus string extraction covers v1, at the cost of some misses.
 *
 * Usage:
 *   node check-ui-guidelines.mjs [--src src] [--list] [--report-only]
 *   node check-ui-guidelines.mjs [--baseline file] [--update-baseline]
 * Config: anti-slop.config.json "uiGuidelines" (src, rules).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { walk } from './lib.mjs';
import { applyIgnorePaths, gateArgs } from './cli.mjs';
import { loadConfig } from './config.mjs';
import { baselineGate } from './baseline.mjs';

const EXTENSIONS = ['.tsx', '.jsx', '.html', '.css'];

/** Tags with attributes; braces may contain one level of `{}` (arrow bodies). */
const TAG_RE = /<([A-Za-z][\w.]*)\b((?:"[^"]*"|'[^']*'|\{[^{}]*\}|[^>"'{])*)\s*(\/?)>/g;
const INTERACTIVE = new Set(['button', 'a', 'input', 'select', 'textarea', 'label', 'summary']);

const lineAt = (source, index) => source.slice(0, index).split('\n').length;

/** Attribute value: quoted, template or braced; null when absent. */
function attrValue(attrs, name) {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{\`([^\`]*)\`\\}|\\{([^}]*)\\})`,
  ).exec(attrs);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? match[4] ?? '';
}

const hasAttr = (attrs, name) => new RegExp(`\\b${name}\\s*(?:=|\\s|$)`).test(attrs);

/** Class tokens from className/class, including strings inside cn()/clsx(). */
function classTokens(attrs) {
  const parts = [];
  for (const name of ['className', 'class']) {
    const value = attrValue(attrs, name);
    if (value) parts.push(value.replace(/\$\{[^}]*\}/g, ' '));
  }
  const call = /\b(?:cn|clsx|classNames)\(([\s\S]*?)\)/.exec(attrs);
  if (call) for (const match of call[1].matchAll(/["'`]([^"'`]*)["'`]/g)) parts.push(match[1]);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Shared context: source, scanned tags and a line helper. */
function context(source) {
  const tags = [];
  for (const match of source.matchAll(TAG_RE)) {
    const attrs = match[2].replace(/\s*\/$/, '');
    tags.push({
      raw: match[1],
      name: match[1].toLowerCase(),
      // PascalCase is a component, not an element: its accessibility is the
      // component's contract, not this file's markup.
      intrinsic: !/^[A-Z]/.test(match[1]),
      attrs,
      selfClosing: match[3] === '/' || /\/\s*$/.test(match[2]),
      start: match.index,
      end: match.index + match[0].length,
      line: lineAt(source, match.index),
    });
  }
  return { source, tags };
}

const has = (text, token) => new RegExp(`(^|[\\s"':])${token}($|[\\s"'.:])`).test(text);

/** Rule table. Each check returns [{ line, message }]. */
export const RULES = [
  {
    id: 'ui.outline-none',
    summary: 'outline-none without a focus-visible ring or outline',
    check({ tags }) {
      const found = [];
      for (const tag of tags) {
        const classes = classTokens(tag.attrs);
        if (!classes || !/\boutline-none\b/.test(classes)) continue;
        if (/focus-visible:(ring|outline)-/.test(classes) || /data-\[focus-visible\]/.test(classes)) continue;
        found.push({ line: tag.line, message: 'outline-none without focus-visible:ring-*/outline-*' });
      }
      return found;
    },
  },
  {
    id: 'ui.transition-all',
    summary: 'transition-all or `transition: all` animates every property',
    check({ source, tags }) {
      const found = [];
      for (const tag of tags) {
        if (has(classTokens(tag.attrs), 'transition-all')) {
          found.push({ line: tag.line, message: 'transition-all; name the properties' });
        }
      }
      for (const match of source.matchAll(/transition\s*:\s*all\b/g)) {
        found.push({ line: lineAt(source, match.index), message: 'transition: all; name the properties' });
      }
      return found;
    },
  },
  {
    id: 'ui.icon-button-label',
    summary: 'icon-only button without an accessible name',
    check({ source, tags }) {
      const found = [];
      for (const tag of tags) {
        if (!tag.intrinsic || tag.name !== 'button') continue;
        if (hasAttr(tag.attrs, 'aria-label') || hasAttr(tag.attrs, 'aria-labelledby')) continue;
        const close = tag.selfClosing ? -1 : source.indexOf('</button>', tag.end);
        const inner = tag.selfClosing ? '' : source.slice(tag.end, close === -1 ? source.length : close);
        const text = inner.replace(/<[^>]*>/g, ' ').trim();
        if (/\w/.test(text) || /\bsr-only\b/.test(inner)) continue;
        found.push({ line: tag.line, message: 'icon-only <button> without aria-label or sr-only text' });
      }
      return found;
    },
  },
  {
    id: 'ui.click-div',
    summary: 'non-interactive element with onClick and no role',
    check({ tags }) {
      const found = [];
      for (const tag of tags) {
        if (!tag.intrinsic || INTERACTIVE.has(tag.name) || !hasAttr(tag.attrs, 'onClick')) continue;
        if (hasAttr(tag.attrs, 'role')) continue;
        found.push({ line: tag.line, message: `<${tag.name} onClick> without role/keyboard handling` });
      }
      return found;
    },
  },
  {
    id: 'ui.paste-blocked',
    summary: 'onPaste handler calls preventDefault',
    check({ source }) {
      const found = [];
      for (const match of source.matchAll(/onPaste\s*=/g)) {
        const slice = source.slice(match.index, match.index + 240);
        if (slice.includes('preventDefault')) {
          found.push({ line: lineAt(source, match.index), message: 'onPaste blocks pasting (preventDefault)' });
        }
      }
      return found;
    },
  },
  {
    id: 'ui.img-alt',
    summary: '<img> without alt (alt="" is valid)',
    check({ tags }) {
      return tags
        .filter((tag) => tag.intrinsic && tag.name === 'img' && !hasAttr(tag.attrs, 'alt'))
        .map((tag) => ({ line: tag.line, message: '<img> without alt (use alt="" for decorative)' }));
    },
  },
  {
    id: 'ui.img-dimensions',
    summary: '<img> without width/height, fill or size-*',
    check({ tags }) {
      return tags
        .filter((tag) => {
          if (!tag.intrinsic || tag.name !== 'img') return false;
          if (hasAttr(tag.attrs, 'width') && hasAttr(tag.attrs, 'height')) return false;
          if (hasAttr(tag.attrs, 'fill')) return false;
          return !/\bsize-/.test(classTokens(tag.attrs));
        })
        .map((tag) => ({ line: tag.line, message: '<img> without width/height (layout shift)' }));
    },
  },
  {
    id: 'ui.zoom-disabled',
    summary: 'viewport disables zoom',
    check({ source }) {
      const found = [];
      for (const match of source.matchAll(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/gi)) {
        if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1\b/i.test(match[0])) {
          found.push({ line: lineAt(source, match.index), message: 'viewport disables pinch zoom' });
        }
      }
      return found;
    },
  },
  {
    id: 'ui.ellipsis',
    summary: 'literal "..." instead of the ellipsis character',
    check({ source }) {
      const found = [];
      for (const match of source.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*?)\1/g)) {
        const text = match[2];
        if (!text.includes('...') || text.includes('${')) continue;
        if (/^(?:\.{1,2}\/|https?:)/.test(text)) continue;
        found.push({ line: lineAt(source, match.index), message: 'three dots in a UI string; use …' });
      }
      return found;
    },
  },
  {
    id: 'ui.drag-affordance',
    summary: 'pointer drag without select-none/touch-none',
    check({ source }) {
      const found = [];
      for (const match of source.matchAll(/setPointerCapture\s*\(/g)) {
        if (/\bselect-none\b/.test(source) && /\btouch-none\b/.test(source)) continue;
        found.push({ line: lineAt(source, match.index), message: 'drag without select-none + touch-none' });
      }
      return found;
    },
  },
  {
    id: 'ui.reduced-motion',
    summary: 'animation without a prefers-reduced-motion guard',
    check({ source }) {
      if (/prefers-reduced-motion/.test(source)) return [];
      const found = [];
      for (const match of source.matchAll(/@keyframes\b|animation\s*:/g)) {
        found.push({ line: lineAt(source, match.index), message: 'animation without prefers-reduced-motion' });
        break;
      }
      return found;
    },
  },
  {
    id: 'ui.hardcoded-intl',
    summary: 'toLocale*String() without locale/options',
    check({ source }) {
      return [...source.matchAll(/\.toLocale(?:Date|Time)?String\(\s*\)/g)].map((match) => ({
        line: lineAt(source, match.index),
        message: 'toLocale*String() without a locale or options',
      }));
    },
  },
  {
    id: 'ui.min-w-0',
    summary: 'flex-1 truncate/line-clamp child without min-w-0',
    check({ tags }) {
      const found = [];
      for (const tag of tags) {
        const classes = classTokens(tag.attrs);
        if (!classes || !/\bflex-1\b/.test(classes)) continue;
        if (!/\btruncate\b|\bline-clamp-/.test(classes)) continue;
        if (/\bmin-w-0\b/.test(classes)) continue;
        found.push({ line: tag.line, message: 'flex-1 with truncate/line-clamp needs min-w-0' });
      }
      return found;
    },
  },
];

/** Every finding in one source, with the rule id attached. */
export function detect(source, fileName = 'file.tsx') {
  const known = new Set(RULES.map((rule) => rule.id));
  if (known.size !== RULES.length) throw new Error('duplicate rule id');
  const found = [];
  for (const rule of RULES) {
    for (const hit of rule.check(context(source))) {
      found.push({ rule: rule.id, file: fileName, line: hit.line, message: hit.message });
    }
  }
  return found;
}

const SEVERITIES = new Set(['warn', 'error', 'off']);

/** Severity for one rule; anything unrecognised falls back to warn. */
export function ruleSeverity(rules, rule) {
  const value = rules?.[rule];
  return SEVERITIES.has(value) ? value : 'warn';
}

/**
 * Config problems a typo would otherwise hide: an unknown rule id (disabled
 * nothing, silently) and an unknown severity (behaved as warn while printing
 * the misspelling). Both are reported, neither throws.
 */
export function validateRules(rules = {}) {
  const known = new Set(RULES.map((rule) => rule.id));
  const unknownRules = [];
  const badSeverities = [];
  for (const [rule, severity] of Object.entries(rules ?? {})) {
    if (!known.has(rule)) unknownRules.push(rule);
    else if (!SEVERITIES.has(severity)) badSeverities.push(`${rule}=${JSON.stringify(severity)}`);
  }
  return { unknownRules, badSeverities };
}

/** Apply config severities; `off` rules are skipped, default is warn. */
export function applySeverity(findings, rules = {}) {
  return findings
    .map((finding) => ({ ...finding, severity: ruleSeverity(rules, finding.rule) }))
    .filter((finding) => finding.severity !== 'off');
}

/** All findings under a scan root, with severities applied. */
export function collectFindings(srcAbs, rules = {}, { ignorePaths = [] } = {}) {
  const walked = walk(srcAbs, srcAbs, { extensions: EXTENSIONS });
  // Same helper the other gates use, so the exemption is printed rather than
  // silent: "Ignoring N file(s) matching uiGuidelines.ignorePaths (...)".
  const files = applyIgnorePaths(walked, ignorePaths, {
    label: 'uiGuidelines.ignorePaths',
    src: srcAbs,
  });
  const findings = [];
  for (const file of files) {
    const source = readFileSync(file.full, 'utf8');
    findings.push(...applySeverity(detect(source, file.rel), rules));
  }
  return { findings, scanned: files.length };
}

/**
 * Vendor roots detected from a marker, never guessed from a folder name.
 *
 * A shadcn install ships `components.json` naming where its primitives live
 * (`aliases.ui`, e.g. `@/components/ui`). Those files are vendored: a missing
 * focus ring is fixed upstream, and a repo adopting the gate should not have to
 * rediscover that on day one. Derived from the project's own alias, so the
 * exemption follows its layout; a repo without the marker gets no exemption.
 */
export function vendorIgnorePaths(root) {
  const marker = path.join(root, 'components.json');
  if (!existsSync(marker)) return [];
  try {
    const config = JSON.parse(readFileSync(marker, 'utf8').replace(/^\uFEFF/, ''));
    const ui = config?.aliases?.ui;
    if (typeof ui !== 'string' || ui.trim() === '') return [];
    const aliased = ui.startsWith('@') || ui.startsWith('~');
    const tail = (aliased ? ui.slice(ui.indexOf('/') + 1) : ui).replace(/^\/+|\/+$/g, '');
    return tail ? [`**/${tail}/**`] : [];
  } catch {
    return [];
  }
}

/**
 * Config problems a typo would otherwise hide: an unknown rule id (which would
 * silently disable nothing) and an unknown severity (which would behave as warn
 * while printing the misspelling). Reported, never fatal.
 */
function reportConfigProblems(rules) {
  const { unknownRules, badSeverities } = validateRules(rules);
  if (unknownRules.length > 0) {
    console.error(
      `[warn] uiGuidelines.rules: unknown rule id(s): ${unknownRules.join(', ')} - ignored. ` +
        'Run with --list to see the ids.',
    );
  }
  if (badSeverities.length > 0) {
    console.error(
      `[warn] uiGuidelines.rules: severity must be "warn", "error" or "off": ${badSeverities.join(', ')} - treated as warn.`,
    );
  }
}

/**
 * Ignore globs: an explicit `ignorePaths` wins (`[]` means "no exemptions at
 * all"); otherwise a shadcn marker exempts its own primitives, announced once so
 * the exemption is never silent.
 */
function resolveIgnorePaths(cfg) {
  const configured = Array.isArray(cfg.ignorePaths) ? cfg.ignorePaths : null;
  if (configured !== null) return configured;
  const vendor = vendorIgnorePaths(process.cwd());
  if (vendor.length > 0) {
    console.log(
      `[note] components.json found: ignoring ${vendor.join(', ')} by default (vendored shadcn\n` +
        '       primitives - fixes belong upstream). Set uiGuidelines.ignorePaths to change it, or [] to disable.',
    );
  }
  return vendor;
}

function main() {
  const config = loadConfig();
  const cfg = config.uiGuidelines ?? {};
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage:
      'Usage: node check-ui-guidelines.mjs [--src src] [--list] [--report-only]\n' +
      '       node check-ui-guidelines.mjs [--baseline file] [--update-baseline]\n' +
      'Config: anti-slop.config.json "uiGuidelines" (src, rules: { "ui.outline-none": "error" | "warn" | "off" }).\n' +
      'Rules default to warn; only `error` rules fail. Baseline makes adoption incremental.\n' +
      'Attribution: Vercel Web Interface Guidelines (MIT), pinned commit 434b7f9.',
    spec: {
      '--src': 'string',
      '--list': 'flag',
      '--report-only': 'flag',
      '--baseline': 'string',
      '--update-baseline': 'flag',
      '--force': 'flag',
    },
    defaults: { src: cfg.src ?? 'src' },
  });

  if (args.list) {
    for (const rule of RULES) console.log(`${rule.id}\t${rule.summary}`);
    process.exit(0);
  }

  const srcAbs = path.resolve(args.src);
  if (!existsSync(srcAbs)) {
    console.log(`[ok] No sources under ${args.src} - the UI guidelines gate is INERT.`);
    process.exit(0);
  }

  const rules = cfg.rules && typeof cfg.rules === 'object' ? cfg.rules : {};
  const ignorePaths = resolveIgnorePaths(cfg);
  reportConfigProblems(rules);
  const { findings, scanned } = collectFindings(srcAbs, rules, { ignorePaths });

  const errors = findings.filter((finding) => finding.severity === 'error');
  const byFile = {};
  for (const finding of errors) byFile[finding.file] = (byFile[finding.file] ?? 0) + 1;

  const decision = baselineGate({
    args,
    section: 'uiGuidelines',
    current: byFile,
    unit: 'error finding(s)',
    fixLine:
      'Fix: correct the finding, or set the rule to warn/off in uiGuidelines.rules if it is not a defect here.',
  });

  if (findings.length === 0) {
    console.log(`[ok] 0 UI guideline finding(s) in ${scanned} file(s).`);
    process.exit(0);
  }

  for (const finding of findings) {
    console.log(`  ${finding.severity.padEnd(5)} ${finding.rule}  ${finding.file}:${finding.line}  ${finding.message}`);
  }
  console.log(
    `\n${errors.length} error, ${findings.length - errors.length} warn in ${scanned} file(s).` +
      (errors.length === 0 ? ' Warnings do not fail; set a rule to "error" to enforce it.' : ''),
  );

  if (decision === 'fail') process.exit(args.reportOnly ? 0 : 1);
  // No baseline yet: an `error` rule is enforced directly.
  if (decision === 'none' && errors.length > 0) process.exit(args.reportOnly ? 0 : 1);
  process.exit(0);
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
