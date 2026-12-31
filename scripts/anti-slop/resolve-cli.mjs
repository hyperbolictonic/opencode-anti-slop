/**
 * resolve-cli.mjs — find a command line tool Node can actually spawn.
 *
 * Node cannot spawn the `.cmd` shims npm and pnpm write on Windows without a
 * shell, and a shell would re-parse arguments that carry JSON. So the shim is
 * read for the program it wraps, and that is spawned directly.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** The program a Windows `.cmd` shim wraps, or null. The bundled `node.exe` a shim may name first is not it. */
export function shimTarget(text, shimDir) {
  const names = [...text.matchAll(/"([^"]+\.(?:exe|js|mjs|cjs))"/gi)].map((match) => match[1]);
  const target = names.find((name) => !/(^|[\\/])node\.exe$/i.test(name));
  // pnpm writes `%~dp0\..\x`, npm writes `%dp0%\x`; both mean the shim's folder.
  return target ? target.replace(/%~dp0|%dp0%/gi, `${shimDir}${path.sep}`) : null;
}

function probe(cmd, prefix = []) {
  const r = spawnSync(cmd, [...prefix, '--version'], { encoding: 'utf8', timeout: 15000 });
  return !r.error && r.status === 0 ? { cmd, prefix } : null;
}

/** `{ cmd, prefix }` to spawn `name` with, or null when it is not installed. `override` is an explicit path, tried first. */
export function resolveCli(name, override) {
  const explicit = override ? probe(override) : null;
  if (explicit) return explicit;
  if (process.platform === 'win32') {
    const where = spawnSync('where.exe', [`${name}.cmd`], { encoding: 'utf8' });
    for (const shim of (where.stdout ?? '').split(/\r?\n/).filter(Boolean)) {
      let target;
      try {
        target = shimTarget(readFileSync(shim, 'utf8'), path.dirname(shim));
      } catch {
        continue;
      }
      if (!target) continue;
      const hit = /\.exe$/i.test(target) ? probe(target) : probe(process.execPath, [target]);
      if (hit) return hit;
    }
  }
  return probe(name);
}
