/**
 * install-config.mjs — the starter `anti-slop.config.json` and what to say
 * about it. Split out of install.mjs because that file sits on the modularity
 * budget and this is one responsibility: scaffold the tuning surface, then
 * name the one thing the scaffold cannot enforce.
 *
 * Zero dependencies. The caller owns the file writes it passes in.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The sections every install starts with. Preset config is merged per section. */
export function starterConfig(wantReviewer) {
  return {
    duplicates: { src: 'src', minTokens: 50, threshold: 3, ignore: [] },
    modularity: { src: 'src', maxFileLines: 500, maxFunctionLines: 80, maxClassMethods: 10 },
    docs: { src: 'src', ignorePaths: [], ignoreExports: [] },
    imports: { deny: [] },
    affordances: { src: 'src', reportPath: 'docs/AFFORDANCES.md', allow: [] },
    uiGuidelines: { src: 'src', rules: {} },
    reactChurn: { src: 'src', rules: {} },
    review: { enabled: wantReviewer },
  };
}

/**
 * Write the config when the target has none. An existing file is never
 * rewritten: it may carry a repo's own thresholds.
 *
 * Returns the path and whether it was created, so the caller can report it.
 */
export function writeStarterConfig({ target, preset, wantReviewer, mergeStarterConfig }) {
  const configDest = path.join(target, 'anti-slop.config.json');
  if (existsSync(configDest)) return { path: configDest, created: false };
  const merged = mergeStarterConfig(starterConfig(wantReviewer), preset?.config ?? null);
  if (preset?.extensions) merged.scan = { extensions: preset.extensions };
  writeFileSync(configDest, `${JSON.stringify(merged, null, 2)}\n`);
  return { path: configDest, created: true };
}

/** `gates.extra` entries, or an empty list when absent or unparsable. */
export function extraGateNames(configDest) {
  try {
    const extra = JSON.parse(readFileSync(configDest, 'utf8').replace(/^\uFEFF/, ''))?.gates?.extra;
    return Array.isArray(extra) ? extra.map((entry) => entry?.name ?? 'unnamed') : [];
  } catch {
    return [];
  }
}

/**
 * A repo-owned gate that needs a dependency cannot run in the kit's workflow,
 * which installs nothing (#92). Say it once, at install time, rather than
 * leaving a `[skip]` in CI that reads like a pass.
 */
export function printExtraGatesNote(configDest) {
  const names = extraGateNames(configDest);
  if (names.length === 0) return;
  console.log(
    `[note] gates.extra has ${names.length} repo-owned gate(s): the kit's CI workflow installs\n` +
      '       nothing, so a dependency-backed gate prints [skip] there. Mirror it in your\n' +
      '       own workflow (see the anti-slop-setup skill, step 4); a skip fails the batch\n' +
      '       unless it is listed in gates.allowSkips.',
  );
}
