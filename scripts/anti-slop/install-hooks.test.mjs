/**
 * Installer: git hooks are kit-owned files.
 *
 * A re-run or upgrade must refresh a hook this kit wrote — otherwise a repo
 * silently keeps a hook missing every gate added since it was installed. A hook
 * the user wrote must never be touched without --force.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOKS = fileURLToPath(new URL('./install-hooks.mjs', import.meta.url));
const ADVISOR = fileURLToPath(new URL('./upgrade-check.mjs', import.meta.url));
const SIGNATURE = 'installed by scripts/anti-slop/install-hooks.mjs';

/** A repo-shaped dir: install-hooks only needs a .git directory to exist. */
function repo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-hooks-'));
  mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
  return dir;
}

const run = (dir, args = []) => spawnSync(process.execPath, [HOOKS, ...args], { cwd: dir, encoding: 'utf8' });
const hook = (dir, name) => path.join(dir, '.git', 'hooks', name);

test('hooks: a fresh install writes both, carrying the kit signature', () => {
  const dir = repo();
  try {
    const result = run(dir);
    assert.equal(result.status, 0, result.stderr);
    for (const name of ['pre-commit', 'pre-push']) {
      const body = readFileSync(hook(dir, name), 'utf8');
      assert.match(body, new RegExp(SIGNATURE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(readFileSync(hook(dir, 'pre-commit'), 'utf8'), /run-gates\.mjs --staged/);
    assert.match(readFileSync(hook(dir, 'pre-push'), 'utf8'), /release-review\.mjs --tag/);
    assert.match(readFileSync(hook(dir, 'pre-push'), 'utf8'), /anti-slop:hooks v2/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: a kit hook is refreshed on re-run, a user hook is left alone', () => {
  const dir = repo();
  try {
    assert.equal(run(dir).status, 0);

    // Stale kit hook: signature present, body from an older version.
    writeFileSync(
      hook(dir, 'pre-commit'),
      `#!/bin/sh\n# anti-slop pre-commit gate (${SIGNATURE})\n# stale body\nexit 0\n`,
    );
    const refreshed = run(dir);
    assert.equal(refreshed.status, 0, refreshed.stderr);
    assert.match(refreshed.stdout, /\[refresh\] pre-commit/);
    assert.match(readFileSync(hook(dir, 'pre-commit'), 'utf8'), /run-gates\.mjs --staged/);

    // Someone else's hook: no signature, so it must survive untouched.
    const custom = '#!/bin/sh\n# my own hook\nnpm test\n';
    writeFileSync(hook(dir, 'pre-commit'), custom);
    const skipped = run(dir);
    assert.equal(skipped.status, 0, skipped.stderr);
    assert.match(skipped.stderr, /not written by the kit/);
    assert.equal(readFileSync(hook(dir, 'pre-commit'), 'utf8'), custom);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: --force still overwrites a hook the kit did not write', () => {
  const dir = repo();
  try {
    const custom = '#!/bin/sh\n# my own hook\n';
    writeFileSync(hook(dir, 'pre-commit'), custom);
    const result = run(dir, ['--force']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(hook(dir, 'pre-commit'), 'utf8'), /run-gates\.mjs --staged/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: --pre-commit-only still leaves pre-push uninstalled', () => {
  const dir = repo();
  try {
    const result = run(dir, ['--pre-commit-only']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[skip\] pre-push/);
    assert.equal(existsSync(hook(dir, 'pre-push')), false, 'pre-push must not be written');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: pre-push runs the release guard for tag pushes only', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-tag-hook-'));
  const scripts = fileURLToPath(new URL('.', import.meta.url));
  const git = (...args) =>
    spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  try {
    cpSync(scripts, path.join(dir, 'scripts', 'anti-slop'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'hook', version: '1.0.0' }));
    writeFileSync(path.join(dir, '.gitignore'), '.anti-slop/\n');
    writeFileSync(
      path.join(dir, 'anti-slop.config.json'),
      JSON.stringify({
        release: { enabled: true, tagPattern: 'v*', baseRef: 'HEAD~1', recordDir: '.anti-slop/reviews' },
        review: { maxFiles: 1 },
      }),
    );
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'base.ts'), 'export const a = 1;\n');
    assert.equal(git('init', '-q').status, 0);
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    for (const name of ['a', 'b', 'c']) writeFileSync(path.join(dir, 'src', `${name}.ts`), `export const ${name} = 1;\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'change');
    git('tag', 'v1.0.0');
    assert.equal(run(dir).status, 0);
    const oid = git('rev-parse', 'v1.0.0').stdout.trim();
    const stdinFile = path.join(dir, '.git', 'tag-push.txt');
    // local_ref is HEAD (git push origin HEAD:refs/tags/v1.0.0): the remote ref is what names the tag.
    writeFileSync(stdinFile, `HEAD ${oid} refs/tags/v1.0.0 ${'0'.repeat(40)}\n`);
    const blocked = spawnSync('git', ['hook', 'run', '--to-stdin=.git/tag-push.txt', 'pre-push'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const blockedOut = `${blocked.stdout}\n${blocked.stderr}`;
    assert.equal(blocked.status, 1, blockedOut);
    assert.match(blockedOut, /release-review: blocked - tag v1\.0\.0/);

    const recorded = spawnSync(
      process.execPath,
      [path.join(dir, 'scripts', 'anti-slop', 'record-review.mjs'), '--verdict', 'accept'],
      { cwd: dir, encoding: 'utf8' },
    );
    assert.equal(recorded.status, 0, recorded.stderr);
    const passed = spawnSync('git', ['hook', 'run', '--to-stdin=.git/tag-push.txt', 'pre-push'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const passedOut = `${passed.stdout}\n${passed.stderr}`;
    assert.equal(passed.status, 0, passedOut);
    assert.match(passedOut, /review record accepted/);

    // An alias refspec (v1.1:refs/tags/v1.0.0) must check the pushed commit, not the old local v1.0.0 tag.
    writeFileSync(path.join(dir, 'src', 'a.ts'), '/** When to use: test. */\nexport const a = 2;\n');
    git('add', 'src/a.ts');
    git('commit', '--no-verify', '-q', '-m', 'post-review fix');
    const next = git('rev-parse', 'HEAD').stdout.trim();
    writeFileSync(stdinFile, `HEAD ${next} refs/tags/v1.0.0 ${'0'.repeat(40)}\n`);
    const alias = spawnSync('git', ['hook', 'run', '--to-stdin=.git/tag-push.txt', 'pre-push'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const aliasOut = `${alias.stdout}\n${alias.stderr}`;
    assert.equal(alias.status, 1, aliasOut);
    assert.match(aliasOut, /release-review: blocked - tag v1\.0\.0/);

    // Deleting a remote tag is not a release.
    writeFileSync(stdinFile, `(delete) ${'0'.repeat(40)} refs/tags/v1.0.0 ${oid}\n`);
    const deleted = spawnSync('git', ['hook', 'run', '--to-stdin=.git/tag-push.txt', 'pre-push'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const deletedOut = `${deleted.stdout}\n${deleted.stderr}`;
    assert.equal(deleted.status, 0, deletedOut);
    assert.doesNotMatch(deletedOut, /release-review/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: pre-push nudges for review only when review-scope says it is needed', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-nudge-'));
  const scripts = fileURLToPath(new URL('.', import.meta.url));
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  try {
    cpSync(scripts, path.join(dir, 'scripts', 'anti-slop'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'nudge', version: '1.0.0' }));
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');

    assert.equal(git(['init']).status, 0);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'test']);
    assert.equal(git(['add', '.']).status, 0);
    assert.equal(git(['commit', '-m', 'baseline']).status, 0);
    assert.equal(run(dir).status, 0);

    // Six untracked modules: past the default maxFiles=5, so review is warranted.
    for (let i = 0; i < 6; i += 1) {
      writeFileSync(path.join(dir, 'src', `module-${i}.ts`), `export const value${i} = ${i};\n`);
    }
    const nudged = spawnSync('git', ['hook', 'run', 'pre-push'], { cwd: dir, encoding: 'utf8' });
    const nudgedOut = `${nudged.stdout}\n${nudged.stderr}`;
    assert.equal(nudged.status, 0, nudgedOut);
    // git hook run routes hook output to stderr, so assert on both streams.
    assert.match(nudgedOut, /\[review\] needed/);
    assert.match(nudgedOut, /nudge: run \/review/);

    // Back to a one-file diff: the nudge must be silent, not noisy.
    for (let i = 0; i < 6; i += 1) rmSync(path.join(dir, 'src', `module-${i}.ts`));
    const quiet = spawnSync('git', ['hook', 'run', 'pre-push'], { cwd: dir, encoding: 'utf8' });
    const quietOut = `${quiet.stdout}\n${quiet.stderr}`;
    assert.equal(quiet.status, 0, quietOut);
    assert.doesNotMatch(quietOut, /nudge: run \/review/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A real repository with one commit, plus a git runner bound to it. */
function gitRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'antislop-hooks-git-'));
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  return { dir, git };
}

test('hooks: installing from a linked worktree writes the hooks git runs there', () => {
  const { dir, git } = gitRepo();
  const tree = `${dir}-topic`;
  try {
    git('worktree', 'add', '-q', tree, '-b', 'topic');
    const result = run(tree);
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(hook(dir, 'pre-commit'), 'utf8'), /run-gates\.mjs --staged/);
    assert.match(result.stdout, /shared by every worktree/);

    // The upgrade advisor must look in the same place, or it reports them missing.
    const advisor = spawnSync(process.execPath, [ADVISOR, '--offline'], { cwd: tree, encoding: 'utf8' });
    assert.match(advisor.stdout, /\[upgrade\] installed/);
    assert.doesNotMatch(`${advisor.stdout}${advisor.stderr}`, /pre-(commit|push) hook/);
  } finally {
    rmSync(tree, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: core.hooksPath elsewhere fails loudly instead of writing hooks git ignores', () => {
  const { dir, git } = gitRepo();
  try {
    git('config', 'core.hooksPath', '.husky/_');
    for (const args of [[], ['--force']]) {
      const result = run(dir, args);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /core\.hooksPath/);
      assert.match(result.stderr, /run-gates\.mjs --staged/, 'the message must name the line to add');
      assert.equal(existsSync(hook(dir, 'pre-commit')), false);
      assert.equal(existsSync(path.join(dir, '.husky', '_', 'pre-commit')), false);
    }
    // Pointing at the default directory is not a hook manager.
    git('config', 'core.hooksPath', path.join(dir, '.git', 'hooks'));
    assert.equal(run(dir).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
