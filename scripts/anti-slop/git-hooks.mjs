/**
 * git-hooks.mjs — where git actually runs hooks for a checkout.
 *
 * `.git/hooks` is only the default: in a linked worktree `.git` is a file and
 * the hooks live in the main checkout, and `core.hooksPath` (Husky, lefthook, a
 * global hooks directory) makes git ignore `.git/hooks` altogether. Assuming
 * the default crashed the installer in the first case and reported success for
 * hooks that never run in the second.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Locate the hooks directory git uses for `root`: `{ dir, custom, shared }`.
 * `custom` means core.hooksPath points away from the repository's own hooks;
 * `shared` means a linked worktree, whose hooks run for every worktree. Falls
 * back to `.git/hooks` when git cannot answer.
 */
export function locateHooks(root = process.cwd()) {
  const ask = (...args) => {
    const result = spawnSync('git', ['rev-parse', ...args], { cwd: root, encoding: 'utf8' });
    return result.status === 0 ? path.resolve(root, result.stdout.replace(/\r?\n$/, '')) : null;
  };
  const common = ask('--git-common-dir');
  const dir = ask('--git-path', 'hooks');
  if (!common || !dir) {
    return { dir: path.join(path.resolve(root), '.git', 'hooks'), custom: false, shared: false };
  }
  return {
    dir,
    custom: path.relative(path.join(common, 'hooks'), dir) !== '',
    shared: path.relative(common, ask('--git-dir') ?? common) !== '',
  };
}
