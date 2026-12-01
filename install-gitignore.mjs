/**
 * install-gitignore.mjs
 *
 * .gitignore hygiene for an install: the local key file and the model cache must
 * never be committed. Only the missing entries are appended, so a user's file is
 * never rewritten and a re-run does not duplicate lines.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const IGNORE_ENTRIES = ['anti-slop.local.json', '.anti-slop/'];

/** Add the missing anti-slop entries to `dir/.gitignore`, printing what changed. */
export function ensureGitignore(dir) {
  const file = path.join(dir, '.gitignore');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const withoutSlash = (line) => line.trim().replace(/\/+$/, '');
  const present = new Set(existing.split(/\r?\n/).map(withoutSlash));
  const missing = IGNORE_ENTRIES.filter((entry) => !present.has(withoutSlash(entry)));
  if (missing.length === 0) {
    console.log('[ok] .gitignore already ignores anti-slop.local.json and .anti-slop/');
    return;
  }
  const lead = existing && !existing.endsWith('\n') ? '\n' : '';
  const gap = existing ? '\n' : '';
  writeFileSync(
    file,
    `${existing}${lead}${gap}# anti-slop: local keys and model cache\n${missing.join('\n')}\n`,
  );
  console.log(`[ok] ${file} (ignores ${missing.join(', ')})`);
}
