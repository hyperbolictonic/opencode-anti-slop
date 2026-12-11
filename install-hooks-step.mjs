/**
 * install-hooks-step.mjs — the `--hooks` tail of an install.
 *
 * Split out of install.mjs, which sits on the modularity budget. It runs the
 * kit's own `install-hooks.mjs` with the target as the working directory: a
 * kept (edited, or legacy) copy of that script in the target would otherwise
 * write the old hook and leave `.git/hooks` stale (#100).
 *
 * Zero dependencies.
 */

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Refresh the git hooks when `--hooks` was passed. Silent when it was not, or
 * when the target has no `.git` (the caller is told why).
 */
export function refreshHooks({ wantHooks, target, kitRoot, log = console.error }) {
  if (!wantHooks) return;
  if (!existsSync(path.join(target, '.git'))) {
    log('[skip] --hooks requested but no .git directory in target; run git init first.');
    return;
  }
  const fresh = path.join(kitRoot, 'scripts', 'anti-slop', 'install-hooks.mjs');
  const installed = path.join(target, 'scripts', 'anti-slop', 'install-hooks.mjs');
  const script = existsSync(fresh) ? fresh : installed;
  if (!existsSync(script)) return;
  const res = spawnSync(process.execPath, [script], { stdio: 'inherit', cwd: target });
  if (res.error) log(`[warn] hook installer failed: ${res.error.message}`);
}
