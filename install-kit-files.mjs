#!/usr/bin/env node
/**
 * install-kit-files.mjs — the file-level half of the installer.
 *
 * Upgrading used to replace every kit-owned path wholesale, so a repo that
 * adjusted `verify-clean-code` (the two-line edit that moves verification to
 * commit time) lost the edit on the next `npx ...@latest` - while deleting the
 * marker to protect it also stopped every new gate from arriving.
 *
 * This records a per-file hash manifest (`scripts/anti-slop/kit-files.json`):
 * the sha256 of every kit file as the kit last offered it. On upgrade:
 *
 *   unedited (disk hash == recorded)      -> replace
 *   edited   (disk hash != recorded)      -> keep local, write `<file>.kit-new`
 *   missing  (deleted by the repo)        -> write it back
 *   new      (no recorded entry, exists)  -> keep local, write `<file>.kit-new`
 *
 * It is the rpmnew/dpkg-dist pattern: the marker means "a kit is installed",
 * not "everything here is mine to replace".
 *
 * One migration caveat: an install from before this manifest has no recorded
 * hashes, so the first upgrade cannot tell an edit from an old version. Those
 * files are replaced as before, but the previous content is copied to
 * `.anti-slop/pre-upgrade/` first and the run says where it went.
 */

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Where the manifest lives, repo-relative. */
export const MANIFEST_REL = 'scripts/anti-slop/kit-files.json';

/** Kit bookkeeping files never describe themselves. */
const RESERVED = new Set(['kit-files.json', 'kit-version.json']);

/** Where a manifest-less upgrade puts the content it is about to replace. */
const BACKUP_REL = '.anti-slop/pre-upgrade';

/**
 * sha256 of the text with CRLF folded to LF, in the form the manifest stores.
 *
 * Kit files are text, and a checkout that normalises line endings (Linux, or
 * `core.autocrlf` on a fresh clone) is not a local edit. Hashing raw bytes made
 * every unmodified file on such a checkout read as `[keep] ... edited locally`
 * and left the manifest unable to converge (#99).
 */
export function hashContent(content) {
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content);
  return `sha256:${createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex')}`;
}

/**
 * The pre-normalisation hash of the same content. A manifest written by 0.7.14
 * or earlier recorded raw bytes, so it is matched as well: without this, the
 * fix itself would turn every existing install into a conflict.
 */
export function legacyHashContent(content) {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`;
}

/** sha256 of a file on disk, or null when it is absent (a deleted file is not an edit). */
export function hashOf(abs) {
  try {
    return hashContent(readFileSync(abs));
  } catch {
    return null;
  }
}

/** The raw-bytes hash of a file on disk, for matching an older manifest. */
export function legacyHashOf(abs) {
  try {
    return legacyHashContent(readFileSync(abs));
  } catch {
    return null;
  }
}

/**
 * The raw-bytes hash of the file's text rewritten as CRLF. A manifest written
 * on Windows before 0.7.15 recorded CRLF bytes; after a Linux checkout the same
 * text is on disk as LF, so the CRLF form is what that older hash names (#99).
 */
export function legacyHashOfCrlf(abs) {
  try {
    const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    return legacyHashContent(text);
  } catch {
    return null;
  }
}

/** Every file under `dir`, as `/`-separated paths relative to it. */
export function walkRel(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkRel(abs, base));
    else if (entry.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out.sort();
}

/** The stored manifest, or null when this repo has none yet. */
export function readManifest(target) {
  try {
    const parsed = JSON.parse(
      readFileSync(path.join(target, MANIFEST_REL), 'utf8').replace(/^\uFEFF/, ''),
    );
    if (parsed && typeof parsed === 'object' && parsed.files && typeof parsed.files === 'object') {
      return { version: parsed.version ?? null, files: parsed.files };
    }
  } catch {
    /* absent or unreadable: treated as no manifest */
  }
  return null;
}

/** Write the manifest, keys sorted so diffs stay readable. */
export function writeManifest(target, manifest) {
  const file = path.join(target, MANIFEST_REL);
  mkdirSync(path.dirname(file), { recursive: true });
  const keys = Object.keys(manifest.files).sort();
  const sorted = Object.fromEntries(keys.map((key) => [key, manifest.files[key]]));
  writeFileSync(file, `${JSON.stringify({ version: manifest.version, files: sorted }, null, 2)}\n`);
}

/**
 * The kit-owned files to install: everything under each `trees` entry plus each
 * explicit `files` entry, keyed by target-relative path. Later duplicates lose,
 * so a preset skill can override a same-named kit skill by being listed after it.
 */
export function collectJobs({ trees = [], files = [] } = {}) {
  const jobs = [];
  const index = new Map();
  const add = (rel, src) => {
    // A later entry replaces an earlier one: that is how a preset skill
    // overrides a same-named kit skill instead of being silently dropped.
    if (index.has(rel)) jobs[index.get(rel)] = { rel, src };
    else {
      index.set(rel, jobs.length);
      jobs.push({ rel, src });
    }
  };
  for (const tree of trees) {
    for (const rel of walkRel(tree.srcDir)) {
      if (RESERVED.has(path.basename(rel))) continue;
      add(`${tree.destRel}/${rel}`, path.join(tree.srcDir, rel));
    }
  }
  for (const file of files) add(file.rel, file.src);
  return jobs;
}

/**
 * The decision for one file. Pure: no writes, so the same call answers
 * `--dry-run`. `record` is the hash of the version the kit offered, not the
 * content on disk: keeping the offered hash is what makes a local edit stay
 * detected on the upgrade after this one.
 */
export function planFile(job, ctx) {
  const dest = path.join(ctx.target, job.rel);
  const srcHash = hashOf(job.src);
  const destHash = hashOf(dest);
  // Older manifests recorded raw bytes; match those too so this fix does not
  // read every existing install as edited (#99).
  const srcLegacy = legacyHashOf(job.src);
  const destLegacy = legacyHashOf(dest);
  const destLegacyCrlf = legacyHashOfCrlf(dest);
  const recorded = ctx.files[job.rel] ?? null;
  const entry = { ...job, srcHash, destHash, record: srcHash };

  if (destHash === null) return { ...entry, action: 'write', reason: 'missing' };
  if (destHash === srcHash) return { ...entry, action: 'unchanged', reason: 'same' };
  if (ctx.force) return { ...entry, action: 'write', reason: 'forced' };
  // No kit of ours here: a fresh install must not take over a file the target
  // already had (another skills pack, a hand-written command).
  if (!ctx.upgrading) return { ...entry, action: 'skip', reason: 'exists' };
  if (!ctx.hadManifest) return { ...entry, action: 'write', reason: 'migration', backup: true };
  if (recorded === destHash || recorded === destLegacy || recorded === destLegacyCrlf) {
    return { ...entry, action: 'write', reason: 'unmodified' };
  }
  // The kit has not changed this file since it was last offered: nothing to
  // merge, so keep the local edit without nagging every upgrade.
  if (recorded === srcHash || recorded === srcLegacy) {
    return { ...entry, action: 'keep', reason: 'kit-unchanged' };
  }
  return { ...entry, action: 'conflict', reason: 'edited' };
}

/** Plan every job, returning the entries and the manifest to record after them. */
export function planJobs(jobs, ctx) {
  const entries = jobs.map((job) => planFile(job, ctx));
  const files = { ...ctx.files };
  for (const entry of entries) {
    // A skipped file is somebody else's: recording it would claim it as kit-owned.
    if (entry.action !== 'skip') files[entry.rel] = entry.record;
  }
  return { entries, files };
}

function backupFile(target, rel) {
  const from = path.join(target, rel);
  if (!existsSync(from)) return false;
  const to = path.join(target, BACKUP_REL, rel);
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(from, to);
  return true;
}

function describe(entry, ctx) {
  switch (entry.action) {
    case 'write':
      if (ctx.dryRun) return `[plan] ${entry.rel}`;
      return entry.reason === 'forced' ? `[force] ${entry.rel}` : `[ok] ${entry.rel}`;
    case 'unchanged':
      return null;
    case 'skip':
      return `[skip] ${entry.rel} already exists (use --force to overwrite)`;
    case 'keep':
      return `[keep] ${entry.rel} (edited locally; kit version unchanged)`;
    default:
      return ctx.keepLocal
        ? `[keep] ${entry.rel} (edited locally; --keep-local, no .kit-new written)`
        : `[keep] ${entry.rel} (edited locally; new kit version in ${entry.rel}.kit-new)`;
  }
}

/**
 * Apply a plan, printing one line per file that changed state. `dryRun` reports
 * the same lines and writes nothing. Returns the counts used by the summary.
 */
export function applyPlan(plan, ctx) {
  const counts = { written: 0, kept: 0, conflicts: 0, skipped: 0, unchanged: 0, backedUp: 0 };
  for (const entry of plan.entries) {
    const dest = path.join(ctx.target, entry.rel);
    // Routine writes are summarised per tree; only a decision the repo has to
    // act on (kept, conflicted, skipped, or a planned write in --dry-run) prints
    // its own line.
    const line = entry.action === 'write' && !ctx.dryRun ? null : describe(entry, ctx);
    if (entry.action === 'write') {
      if (entry.backup && !ctx.dryRun && backupFile(ctx.target, entry.rel)) counts.backedUp += 1;
      if (!ctx.dryRun) {
        mkdirSync(path.dirname(dest), { recursive: true });
        cpSync(entry.src, dest);
      }
      counts.written += 1;
    } else if (entry.action === 'conflict') {
      if (!ctx.keepLocal && !ctx.dryRun) {
        mkdirSync(path.dirname(dest), { recursive: true });
        cpSync(entry.src, `${dest}.kit-new`);
      }
      counts.conflicts += 1;
    } else if (entry.action === 'keep') {
      counts.kept += 1;
    } else if (entry.action === 'skip') {
      counts.skipped += 1;
    } else {
      counts.unchanged += 1;
    }
    if (line) ctx.log(line);
  }
  return counts;
}

/** One summary line per tree, so 60 files do not print 60 lines. */
function summarise(label, entries) {
  const total = entries.length;
  const changed = entries.filter((entry) => entry.action === 'write').length;
  const kept = entries.filter((entry) => entry.action === 'keep' || entry.action === 'conflict').length;
  const parts = [`${total} file${total === 1 ? '' : 's'}`];
  if (changed) parts.push(`${changed} updated`);
  if (kept) parts.push(`${kept} kept local`);
  return `[ok] ${label} (${parts.join(', ')})`;
}

/**
 * Install or upgrade the kit's files in `target`.
 *
 * `trees` entries are `{ label, srcDir, destRel }`; `files` entries are
 * `{ label, rel, src }` for a single file. Flags: force, keepLocal, dryRun.
 * Returns the summary counts plus the manifest that was written (or would have
 * been, under `dryRun`).
 */
export function installKitFiles({ target, version, trees = [], files = [], flags = {}, log = console.log }) {
  const manifest = readManifest(target);
  const jobs = collectJobs({ trees, files });
  const ctx = {
    target,
    files: manifest?.files ?? {},
    force: Boolean(flags.force),
    keepLocal: Boolean(flags.keepLocal),
    dryRun: Boolean(flags.dryRun),
    upgrading: Boolean(flags.upgrading),
    hadManifest: manifest !== null,
    log,
  };
  const plan = planJobs(jobs, ctx);
  const counts = applyPlan(plan, ctx);

  const claimed = new Set();
  for (const tree of trees) {
    const prefix = `${tree.destRel}/`;
    const entries = plan.entries.filter(
      (entry) => entry.rel.startsWith(prefix) && !claimed.has(entry.rel),
    );
    for (const entry of entries) claimed.add(entry.rel);
    if (entries.length) log(summarise(tree.label ?? tree.destRel, entries));
  }

  if (counts.conflicts > 0) {
    log(
      `[note] ${counts.conflicts} file${counts.conflicts === 1 ? '' : 's'} kept your local edits. ` +
        'Review each .kit-new file, merge what you want, then delete it. --keep-local skips the copies.',
    );
  }
  if (counts.backedUp > 0) {
    log(`[note] ${counts.backedUp} replaced file(s) backed up to ${BACKUP_REL}/ (first upgrade with a manifest).`);
  }

  if (!ctx.dryRun) writeManifest(target, { version, files: plan.files });
  else log(`[plan] dry run: ${counts.written} would be written, ${counts.conflicts} would conflict, nothing changed.`);

  return { ...counts, entries: plan.entries, manifest: { version, files: plan.files } };
}
/**
 * Name kit-owned files an upgrade left uncommitted.
 *
 * The manifest records what the kit offered, so an uncommitted upgrade is
 * indistinguishable from adopter edits on the next run and becomes `.kit-new`
 * noise. This only reports: it never stages, commits, or resets anything, and it
 * stays silent outside a git repo. `dryRun` and a fresh install are skipped.
 */
export function reportDirtyKit(target, files, version, { dryRun, upgrading } = {}) {
  if (dryRun || !upgrading || !existsSync(path.join(target, '.git'))) return;
  const owned = new Set(Object.keys(files ?? {}));
  const result = spawnSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], {
    cwd: target,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) return;
  const dirty = [];
  for (const line of (result.stdout ?? '').split('\n')) {
    if (!line.trim()) continue;
    let rel = line.slice(3).trim();
    if (rel.includes(' -> ')) rel = rel.split(' -> ').pop();
    rel = rel.replace(/^"|"$/g, '').replace(/\\/g, '/');
    if (owned.has(rel)) dirty.push(rel);
  }
  if (dirty.length === 0) return;
  console.log(`[note] the upgrade left ${dirty.length} kit-owned file(s) uncommitted:`);
  for (const rel of dirty.slice(0, 8)) console.log(`       ${rel}`);
  if (dirty.length > 8) console.log(`       ...and ${dirty.length - 8} more`);
  console.log(
    `       Commit them as one "upgrade to ${version}" commit before the next upgrade.\n` +
      '       Uncommitted kit files read as local edits to the manifest.',
  );
}