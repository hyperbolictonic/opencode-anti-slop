/**
 * cli.mjs — shared CLI plumbing for the anti-slop gate scripts.
 *
 * Zero dependencies (Node >= 18, ESM). Source-scanning helpers live in lib.mjs;
 * per-repo config (loading + validation) lives in config.mjs; this module
 * handles flag parsing, gate bootstrap and path-to-file resolution. Keep it
 * free of scanning logic.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk, SOURCE_EXT, IGNORE_FILE, isGenerated } from './lib.mjs';

// --- CLI parsing ---------------------------------------------------------------

/**
 * Parse CLI flags uniformly across gate scripts.
 *
 * spec maps flag -> type: 'string' | 'number' | 'flag' (boolean, no value).
 * argv starts after the script path. Unknown flags and bare positional words
 * land in `positionals`; each script decides whether positionals are an error
 * or file paths.
 *
 * Returns { values: Record<flag, string|number|true>, positionals: string[] }.
 */
export function parseFlags(argv, spec) {
  const values = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    const type = spec[s];
    if (!type) {
      positionals.push(s);
      continue;
    }
    if (type === 'flag') {
      values[s] = true;
      continue;
    }
    const raw = argv[++i];
    if (raw === undefined) {
      throw new Error(`Missing value for ${s}`);
    }
    const v = type === 'number' ? Number(raw) : raw;
    if (type === 'number' && Number.isNaN(v)) {
      throw new Error(`${s} expects a number, got: ${raw}`);
    }
    // `strings` collects repeats instead of overwriting: one flag can carry a
    // list of jobs without inventing a second delimiter syntax.
    if (type === 'strings') values[s] = [...(values[s] ?? []), v];
    else values[s] = v;
  }
  return { values, positionals };
}

/** True when this module is the process entry point, not an imported library. */
export function isMainModule(metaUrl) {
  return Boolean(process.argv[1] && metaUrl === pathToFileURL(path.resolve(process.argv[1])).href);
}

/**
 * Common gate bootstrap: handle -h/--help with `usage`, parse flags per `spec`,
 * and merge flag values over `defaults` (config-supplied). Flag names are
 * camelCased into arg keys: --min-tokens -> args.minTokens, --report-only ->
 * args.reportOnly (flags become true/false).
 *
 * Returns { args, positionals }. Never returns on -h (exits 0) or a parse
 * error (exits 1).
 */
export function bootstrapGate(argv, { usage, spec, defaults }) {
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(usage);
    process.exit(0);
  }
  let parsed;
  try {
    parsed = parseFlags(argv, spec);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  const args = { ...defaults };
  for (const [flag, type] of Object.entries(spec)) {
    const key = flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    args[key] = type === 'flag'
      ? parsed.values[flag] === true
      : (parsed.values[flag] ?? defaults[key]);
  }
  return { args, positionals: parsed.positionals };
}

/** Flags every baseline-aware gate accepts; spread into `spec` beside the gate's own. `--force` comes from gateArgs. */
export const RATCHET_FLAGS = {
  '--report-only': 'flag',
  '--baseline': 'string',
  '--update-baseline': 'flag',
  '--dry-run': 'flag',
  '--summary': 'flag',
  '--no-summary': 'flag',
};

/**
 * Resolve explicit path arguments (files or directories) into { full, rel }
 * source entries, applying the same filters as walk(). Exits 1 on a missing
 * path. Used by gate scripts in git-hook staged-file mode.
 * `opts.includeTests` opts in to test/spec files; `opts.extensions` overrides
 * the scanned extension set (preset support). `opts.staged` takes content from
 * the git index instead of the disk, as `source` on each entry (read it through
 * gateSource): a commit records the index, which the file on disk may not match.
 */
export function collectPathFiles(paths, opts = {}) {
  const { includeTests = false, extensions, staged = false } = opts;
  const exts = extensions ? new Set(extensions) : SOURCE_EXT;
  const files = [];
  for (const p of paths) {
    const abs = path.resolve(p);
    if (!staged && !existsSync(abs)) {
      console.error(`Path not found: ${p}`);
      process.exit(1);
    }
    if (!staged && statSync(abs).isDirectory()) {
      files.push(...walk(abs, abs, opts));
    } else if (
      (SOURCE_EXT.has(path.extname(abs)) || exts.has(path.extname(abs))) &&
      !isGenerated(abs.split(path.sep).join('/')) &&
      (includeTests || !IGNORE_FILE.test(abs))
    ) {
      files.push({ full: abs, rel: path.relative(process.cwd(), abs).split(path.sep).join('/') });
    }
  }
  return staged ? withStagedSource(files) : files;
}

/**
 * Attach each file's staged content as `source`, in one git call however many
 * files are staged. Exits 1 when the index has no such file: judging the disk
 * instead would bring back the mismatch this exists to close.
 */
function withStagedSource(files) {
  if (files.length === 0) return files;
  const { stdout, status, error } = spawnSync('git', ['cat-file', '--batch'], {
    input: files.map((f) => `:./${f.rel}\n`).join(''),
    maxBuffer: Infinity,
  });
  let at = 0;
  return files.map((file) => {
    const eol = status === 0 ? stdout.indexOf('\n', at) : -1;
    const header = eol === -1 ? '' : stdout.toString('utf8', at, eol);
    const size = Number(/ blob (\d+)$/.exec(header)?.[1] ?? NaN);
    if (Number.isNaN(size)) {
      console.error(`Cannot read staged content of ${file.rel}: ${error?.message ?? (header || 'git cat-file failed')}`);
      process.exit(1);
    }
    at = eol + 1 + size + 1;
    return { ...file, source: stdout.toString('utf8', eol + 1, eol + 1 + size) };
  });
}

/** Text a gate must judge for a resolved file: its staged content when collected with `staged`, else the disk. */
export function gateSource(file) {
  return file.source ?? readFileSync(file.full, 'utf8');
}

/**
 * Rewrite per-file `rel` to be relative to the scan root, matching what the
 * full-tree walk produces. Git hooks pass staged paths, which collectPathFiles
 * resolves repo-relative (`src/x.ts`); baselines are keyed scan-relative
 * (`x.ts`), so without this every baselined file looks like new debt on commit.
 * Files outside the scan root keep their repo-relative path (the full run never
 * sees them).
 */
export function toScanRelative(files, src = 'src') {
  const root = path.resolve(src);
  return files.map((f) => {
    const rel = path.relative(root, f.full).split(path.sep).join('/');
    return rel.startsWith('../') || path.isAbsolute(rel) ? f : { ...f, rel };
  });
}

/**
 * Resolve the scan root given to a gate (--src): accepts a directory (walked)
 * or a single file. Exits 1 when the path does not exist.
 * `opts.includeTests` opts in to test/spec files (duplicates.includeTests).
 * `opts.extensions` overrides the scanned extension set (preset support).
 */
export function resolveScanTarget(src, opts = {}) {
  const abs = path.resolve(src);
  if (!existsSync(abs)) {
    console.error(`Source directory not found: ${abs}`);
    process.exit(1);
  }
  if (statSync(abs).isFile()) {
    return collectPathFiles([src], opts);
  }
  return walk(abs, abs, opts);
}

/**
 * bootstrapGate plus the standard positional validation most gates share.
 * Pass allowPositionals: true for gates that accept file-path arguments
 * (git-hook staged mode).
 */
export function gateArgs({ argv, usage, spec, defaults, allowPositionals = false }) {
  // `--force` is a universal escape hatch; only --update-baseline acts on it.
  // Recognised here so every gate accepts it without duplicating the flag.
  const { args, positionals } = bootstrapGate(argv, {
    usage, spec: { '--force': 'flag', ...spec }, defaults,
  });
  if (!allowPositionals && positionals.length > 0) {
    console.error(`Unexpected arguments: ${positionals.join(' ')} (this script takes flags only)`);
    process.exit(1);
  }
  return { args, positionals };
}

// --- per-repo config ----------------------------------------------------------

/**
 * `full` | `summary` for a gate's report. A flag wins over the repo default so
 * one invocation can differ from the hook: `--summary` for brevity, `--no-summary`
 * when reading the whole list. Anything unrecognised is `full`.
 *
 * Gates keep their exit codes regardless of mode — a summary hides rows, never
 * a decision.
 */
export function outputMode(args = {}, cfg = {}) {
  if (args.summary === true) return 'summary';
  if (args.noSummary === true) return 'full';
  return cfg?.output === 'summary' ? 'summary' : 'full';
}

/**
 * Filter resolved files by a docs/duplicates-style ignore-path config:
 * globs are matched against THREE path candidates so every mode and both
 * glob conventions work — the provided rel, repo-relative, and (when `src`
 * is given) scan-root-relative. Tree-wide walks produce scan-root-relative
 * rels; git-hook staged mode produces repo-relative ones; configs may use
 * either convention. Returns the kept files and prints an exclusion notice
 * when any glob is configured and something matched.
 */
export function applyIgnorePaths(files, globs, { label = 'ignorePaths', src } = {}) {
  if (!Array.isArray(globs) || globs.length === 0) return files;
  const srcDir = src ? path.resolve(src) : null;
  const kept = files.filter((f) => {
    const repoRel = path.relative(process.cwd(), f.full).split(path.sep).join('/');
    const scanRel = srcDir ? path.relative(srcDir, f.full).split(path.sep).join('/') : null;
    const candidates = scanRel ? [f.rel, repoRel, scanRel] : [f.rel, repoRel];
    return !candidates.some((p) => matchesAnyGlob(p, globs));
  });
  const excluded = files.length - kept.length;
  if (excluded > 0) {
    console.log(`Ignoring ${excluded} file(s) matching ${label} (${globs.join(', ')}).`);
  }
  return kept;
}

/**
 * Convert a glob (`**`, `*`, `?`) into a RegExp tested against '/'-separated
 * rel paths. `**\/` matches zero or more directories, like minimatch: the
 * documented `src/**\/payments/**` must catch `src/payments/charge.ts` and not
 * only `src/billing/payments/charge.ts`, or a risk-path rule silently misses
 * the shortest (and most common) layout.
 */
export function globToRegex(glob) {
  let pattern = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          pattern += '(?:[\\s\\S]*/)?';
          i += 2;
        } else {
          pattern += '[\\s\\S]*';
          i++;
        }
      } else {
        pattern += '[^/]*';
      }
    } else if (c === '?') {
      pattern += '[^/]';
    } else {
      pattern += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`);
}

/** True when relPath matches any ignore glob. */
export function matchesAnyGlob(relPath, globs) {
  return globs.length > 0 && globs.some((g) => globToRegex(g).test(relPath));
}

/**
 * Files a per-file gate judges: the given paths (staged content with
 * `--staged`), else the whole scan root, minus the section's ignorePaths. Both
 * modes share one path convention, so a hook and a full run agree.
 */
export function gateFiles({ args, positionals, extensions, ignorePaths, label }) {
  const found = positionals.length > 0
    ? collectPathFiles(positionals, { extensions, staged: args.staged })
    : resolveScanTarget(args.src, { extensions });
  return applyIgnorePaths(toScanRelative(found, args.src), ignorePaths, { label, src: args.src });
}
