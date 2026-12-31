#!/usr/bin/env node
/**
 * install-hooks.mjs — wire the anti-slop gates into git hooks of a repo.
 *
 *   pre-commit : checks ONLY staged JS/TS files with check-modularity
 *                (blocking) + reports duplicates (non-blocking). Fast, and
 *                never blocked by legacy code.
 *   pre-push   : full duplicates + imports + encoding + docs-link gates
 *                (blocking) + lint/typecheck/test via `npm run <script>
 *                --if-present`; for tag pushes, the opt-in release-review gate.
 *
 * Run from the target repo root:  node scripts/anti-slop/install-hooks.mjs [--force]
 * Existing hooks are never overwritten without --force. When core.hooksPath sends
 * git elsewhere, nothing is written: the run fails and prints the lines to add.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import { locateHooks } from './git-hooks.mjs';

const force = process.argv.includes('--force');
const preCommitOnly = process.argv.includes('--pre-commit-only');
if (process.argv.includes('-h') || process.argv.includes('--help')) {
  console.log('Usage: node scripts/anti-slop/install-hooks.mjs [--force] [--pre-commit-only]');
  console.log('  --pre-commit-only: skip the pre-push gate. Use when legacy duplication or');
  console.log('  size violations exist repo-wide — pre-push would block every push until');
  console.log('  the cleanup lands. Install the full pair once the gates pass.');
  process.exit(0);
}

const cwd = process.cwd();

if (!existsSync(path.join(cwd, '.git'))) {
  console.error('No .git directory here. Run from the root of a git repository.');
  process.exit(1);
}

const { dir: hooksDir, custom, shared } = locateHooks(cwd);
if (custom) {
  // Not even with --force: the directory belongs to a hook manager that
  // regenerates it, or is global and would run these gates in every repository.
  console.error(
    `[x] No hooks installed: core.hooksPath points git at ${hooksDir}, so .git/hooks would never run.\n` +
    '    Add these to the hook manager that owns it (for Husky, the files in .husky/):\n' +
    '      pre-commit:  node scripts/anti-slop/run-gates.mjs --staged\n' +
    (preCommitOnly ? '' :
      '      pre-push:    node scripts/anti-slop/run-gates.mjs --hook\n' +
      '                   node scripts/anti-slop/run-project-checks.mjs\n') +
    '    Or, to use the kit hooks instead: git config --unset core.hooksPath, then re-run.',
  );
  process.exit(1);
}
mkdirSync(hooksDir, { recursive: true });

const PRE_COMMIT = `#!/bin/sh
# anti-slop pre-commit gate (installed by scripts/anti-slop/install-hooks.mjs)
# anti-slop:hooks v2 - bump this when the hook shape changes; upgrade-check reads it
# One command, one definition. The staged set lives in run-gates --staged, so a
# manual run and this hook cannot drift apart.
node scripts/anti-slop/run-gates.mjs --staged || exit 1
exit 0
`;

const PRE_PUSH = `#!/bin/sh
# anti-slop pre-push gate (installed by scripts/anti-slop/install-hooks.mjs)
# anti-slop:hooks v2 - bump this when the hook shape changes; upgrade-check reads it
# One command, one turn: same gates the agent runs, and an unchanged tree
# since the last pass is a no-op.

# Tag pushes are release events: collect remote refs/tags/* from git's
# pre-push stdin before any child might read it. Match the remote ref (not the
# local one) so HEAD:refs/tags/v1 and <sha>:refs/tags/v1 are guarded too; skip
# deletions. Store <tag>:<oid pushed>; git ref names cannot contain ':'.
tag_refs=""
if [ ! -t 0 ]; then
  while IFS=' ' read -r local_ref local_oid remote_ref remote_oid; do
    case "$remote_ref" in
      refs/tags/*)
        if [ "$local_ref" != "(delete)" ]; then
          case "$local_oid" in
            *[!0]*) tag_refs="$tag_refs \${remote_ref#refs/tags/}:$local_oid" ;;
          esac
        fi
        ;;
    esac
  done
fi

echo "[anti-slop] gates (batched)..."
node scripts/anti-slop/run-gates.mjs --hook || exit 1

echo "[anti-slop] project checks (lint/typecheck/test; skips are printed, not hidden)..."
node scripts/anti-slop/run-project-checks.mjs || exit 1

# Opt-in release guard: only tag pushes are checked; release.enabled false is a pass.
for entry in $tag_refs; do
  tag="\${entry%%:*}"
  oid="\${entry#*:}"
  echo "[anti-slop] release-review gate for tag $tag..."
  node scripts/anti-slop/release-review.mjs --tag "$tag" --commit "$oid" || exit 1
done

# Advisory only: print a review nudge when review-scope says this change is big
# or touches a risk path, and stay silent otherwise. Never blocks the push.
review_note=$(node scripts/anti-slop/review-scope.mjs 2>/dev/null || true)
case "$review_note" in
  *"[review] needed"*)
    printf '%s\n' "$review_note"
    echo "[anti-slop] nudge: run /review (read-only) before pushing - it costs tokens, so it is your call."
    ;;
esac

exit 0
`;

/** The marker every hook this kit writes carries. */
const SIGNATURE = 'installed by scripts/anti-slop/install-hooks.mjs';

/** True when an existing hook was written by this kit, so it is ours to refresh. */
function isKitHook(dest) {
  try {
    return readFileSync(dest, 'utf8').includes(SIGNATURE);
  } catch {
    return false;
  }
}

const writeHook = (name, body) => {
  const dest = path.join(hooksDir, name);
  if (existsSync(dest) && !force) {
    if (!isKitHook(dest)) {
      console.error(`[skip] ${name} already exists and was not written by the kit (use --force to overwrite)`);
      return;
    }
    // Kit-owned: an upgrade must reach it, or a repo keeps a hook missing the
    // gates added since it was installed. Refresh, and say so.
    console.log(`[refresh] ${name} (kit-owned hook)`);
  }
  writeFileSync(dest, body, { mode: 0o755 });
  console.log(`[ok] wrote ${path.relative(cwd, dest)}`);
};

writeHook('pre-commit', PRE_COMMIT);
if (preCommitOnly) {
  console.log('[skip] pre-push (--pre-commit-only)');
} else {
  writeHook('pre-push', PRE_PUSH);
}

if (shared) console.log(`[note] this is a linked worktree: ${hooksDir} is shared by every worktree of the repository.`);

console.log(`
Notes:
- Setting core.hooksPath later makes git ignore these hooks. Verify: git config core.hooksPath
- Pre-commit only checks staged files, so pre-existing violations elsewhere do not block.
- To bypass once in an emergency: git commit --no-verify (use sparingly; it defeats the gate).
`);
