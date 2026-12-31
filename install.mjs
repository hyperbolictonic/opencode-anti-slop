#!/usr/bin/env node
/**
 * install.mjs — install the anti-slop kit into a target repository.
 *
 * Also the npx entrypoint (`bin` in package.json):
 *   npx github:hyperbolictonic/opencode-anti-slop          # install into cwd
 *   npx github:hyperbolictonic/opencode-anti-slop ./app    # explicit target
 *   npx github:hyperbolictonic/opencode-anti-slop --hooks  # + git hooks
 *   npx github:hyperbolictonic/opencode-anti-slop --for <preset>
 *
 * Presets (presets/<name>/manifest.json) select which skills are installed,
 * the scanned file extensions, and the starter config. "default" is the
 * original React/Node kit; presets with "status": "experimental" print a
 * warning and have not been validated against real projects.
 *
 * Copies:
 *   .opencode/skills/<selected skills>   -> <target>/.opencode/skills/
 *   .opencode/commands/*.md           -> <target>/.opencode/commands/
 *   scripts/anti-slop/*.mjs              -> <target>/scripts/anti-slop/
 *   templates/anti-slop-ci.yml           -> <target>/.github/workflows/
 *
 * Upgrades are per file, tracked in scripts/anti-slop/kit-files.json: an
 * unedited kit file is replaced, an edited one is kept beside a `.kit-new`
 * copy of the new version, and a deleted one is restored. See
 * install-kit-files.mjs. Local edits to AGENTS.md, opencode.json and
 * anti-slop.config.json are untouched either way.
 *
 * Then prints the manual setup steps that cannot be safely automated
 * (AGENTS.md snippet, opencode.json instructions, package.json scripts,
 * ESLint setup). --hooks also installs the git pre-commit gate when the
 * target is a git repo.
 *
 * Usage:
 *   npx opencode-anti-slop [target-dir] [--for <preset>] [--force] [--hooks]
 *                          [--keep-local] [--dry-run]
 *   node install.mjs [target-repo-dir] [--for <preset>] [--force] [--hooks]
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { availablePresetNames, resolvePreset, mergeStarterConfig } from './presets/resolve.mjs';
import { ensureGitignore } from './install-gitignore.mjs';
import { printManualSteps } from './install-manual.mjs';
import { printExtraGatesNote, writeStarterConfig } from './install-config.mjs';
import { refreshHooks } from './install-hooks-step.mjs';
import { isEmbeddingChoice, offerEmbeddings } from './scripts/anti-slop/setup-embeddings.mjs';
import { agentFiles, chooseReviewers, modelText } from './install-agents.mjs';
import { hashOf, installKitFiles, reportDirtyKit, writeManifest } from './install-kit-files.mjs';
import {
  CONTEXT_MODES, DIGEST_INSTRUCTION, isContextMode, readContextMode,
} from './scripts/anti-slop/context-mode.mjs';

const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const presetsDir = path.join(kitRoot, 'presets');

function printHelp() {
  const names = ['default', ...availablePresetNames(presetsDir)]
    .filter((v, i, a) => a.indexOf(v) === i);
  console.log([
    'Usage: npx github:hyperbolictonic/opencode-anti-slop [target-dir] [--for <preset>] [--force] [--hooks] [--keep-local] [--dry-run] [--context <mode>] [--review-model <provider/model>] [--no-reviewer] [--goat-reviewer <provider/model>] [--no-goat-reviewer] [--embeddings <provider|none>]',
    '',
    '  target-dir      defaults to the current directory',
    `  --for           install a framework preset (available: ${names.join(', ')})`,
    '  --force         overwrite existing files, including local edits to kit files',
    '  --keep-local    on upgrade, keep local edits without writing .kit-new copies',
    '  --dry-run       report what would happen; change nothing',
    `  --context       always-on prose: ${CONTEXT_MODES.join(' | ')} (default: keep the recorded mode, or standard)`,
    '  --hooks         also install the git pre-commit gate (requires .git)',
    '  --review-model  model for the optional deslop-reviewer subagent (default: inherit the session model)',
  '  --goat-reviewer model for the on-call reviewer (installed only when asked; costs tokens only when invoked)',
  '  --no-goat-reviewer  never install the on-call reviewer',
    '  --embeddings    provider for reuse search, saved for this machine only (default: ask at a terminal, else off)',
    '  --no-reviewer   skip the reviewer agent entirely',
  ].join('\n'));
}

function fail(msg) {
  console.error(msg);
  printHelp();
  process.exit(1);
}

// --- argument parsing ---------------------------------------------------------
const kitTarget = path.resolve(kitRoot);
const argv = process.argv.slice(2);
const flags = new Set();
let forPreset = null;
let targetArg = null;
let reviewModel = null;
let goatModel = null; // on-call reviewer: never installed unless asked for
let contextArg = null;
let embeddings = null;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--for') {
    forPreset = argv[++i];
    if (!forPreset || forPreset.startsWith('--')) {
      fail('--for requires a preset name.');
    }
  } else if (a === '--context') {
    contextArg = argv[++i];
    if (!isContextMode(contextArg)) {
      fail(`--context must be one of: ${CONTEXT_MODES.join(', ')}`);
    }
  } else if (a === '--goat-reviewer') {
    goatModel = argv[++i];
    if (!goatModel || goatModel.startsWith('--')) {
      fail('--goat-reviewer requires a provider/model value (e.g. opencode/gpt-6.2-astra).');
    }
  } else if (a === '--embeddings') {
    embeddings = argv[++i];
    if (!isEmbeddingChoice(embeddings)) fail('--embeddings requires opencode-go, openrouter, voyage, ollama, lmstudio or none.');
  } else if (a === '--no-goat-reviewer') {
    flags.add(a);
  } else if (a === '--review-model') {
    reviewModel = argv[++i];
    if (!reviewModel || reviewModel.startsWith('--')) {
      fail('--review-model requires a provider/model value (e.g. anthropic/claude-sonnet-5-5).');
    }
  } else if (a === '--force' || a === '--hooks' || a === '--no-reviewer'
    || a === '--keep-local' || a === '--dry-run') {
    flags.add(a);
  } else if (a === '-h' || a === '--help') {
    printHelp();
    process.exit(0);
  } else if (a.startsWith('--')) {
    fail(`Unknown option: ${a}`);
  } else if (targetArg === null) {
    targetArg = a;
  } else {
    fail(`Unexpected extra argument: ${a}`);
  }
}

const force = flags.has('--force');
const wantHooks = flags.has('--hooks');
const keepLocal = flags.has('--keep-local');
const dryRun = flags.has('--dry-run');
const target = path.resolve(targetArg ?? process.cwd());

if (!existsSync(target) || !statSync(target).isDirectory()) {
  // A word where a path was expected is almost always a subcommand the CLI does
  // not have (`... upgrade`). Naming the real invocation is cheaper than letting
  // the adopter create a directory called `upgrade` (#95, #97).
  console.error(
    `Target directory not found: ${target}\n` +
      'The positional argument is a directory, not a subcommand: there is no\n' +
      '"upgrade" verb. To update an installed repo, run this from its root:\n' +
      '\n' +
      '    npx opencode-anti-slop@latest . --dry-run   # plan\n' +
      '    npx opencode-anti-slop@latest .             # apply\n',
  );
  process.exit(1);
}
if (kitTarget === target) {
  console.error('Refusing to install the kit into itself. Pass a target directory.');
  process.exit(1);
}

// --- installed-kit detection --------------------------------------------------
// kit-version.json is written by a completed install and is the marker /upgrade
// reads. Its presence means the repo already runs the kit, so kit-owned files are
// refreshed in place: an upgrade must never stamp the new version while leaving
// the old gates behind. (0.6.0 could: the marker said 0.6.1 while
// scripts/anti-slop was still 0.5.0 and check-affordances.mjs was absent.)
const kitPackage = JSON.parse(readFileSync(path.join(kitRoot, 'package.json'), 'utf8'));
const markerPath = path.join(target, 'scripts', 'anti-slop', 'kit-version.json');

/** Version recorded by a completed install, or null when there is no marker. */
function installedVersion() {
  try {
    return JSON.parse(readFileSync(markerPath, 'utf8').replace(/^\uFEFF/, '')).version ?? null;
  } catch {
    return null;
  }
}

const installed = installedVersion();
const upgrading = installed !== null;
// The marker alone does not mean edits are tracked: an install from before the
// manifest has no hashes, so this run cannot tell an edit from an old version.
const hasManifest = existsSync(path.join(target, 'scripts', 'anti-slop', 'kit-files.json'));
if (upgrading) {
  const label =
    installed === kitPackage.version
      ? `[reinstall] ${installed}`
      : `[upgrade] ${installed} -> ${kitPackage.version}`;
  if (hasManifest) {
    console.log(
      `${label}: kit-owned files are compared per file — an edited one is kept and ` +
        'the new version written beside it as <file>.kit-new.',
    );
  } else {
    console.log(
      `${label}: this install has no per-file hashes yet, so kit-owned files are ` +
        'replaced as before —',
    );
    console.log(
      '            their previous content is copied to .anti-slop/pre-upgrade/ first. ' +
        'Later upgrades keep edits.',
    );
  }
  console.log('            AGENTS.md, opencode.json and anti-slop.config.json are left alone.');
}

// --- context mode (#45) --------------------------------------------------------
// Recorded rather than remembered in a shell alias: the mode decides whether the
// digest is written as an instruction, and a runtime flag cannot unload a file.
const previousMode = readContextMode(target);
const contextMode = contextArg ?? previousMode;
if (contextArg && contextArg !== previousMode) {
  console.log(`[context] ${previousMode} -> ${contextArg} (always-on prose only; every gate is unchanged).`);
  // The digest is generated, not installed, so its style is now out of date and
  // the CI index check would fail on a file this command never wrote.
  if (existsSync(path.join(target, 'docs', 'COMPONENT_INDEX.digest.md'))) {
    console.log(
      '[context] the digest style changed: run ' +
        '`node scripts/anti-slop/generate-component-index.mjs` and commit docs/ ' +
        '(CI --check fails until you do).',
    );
  }
}
if (contextMode === 'lean') {
  console.log(`[context] lean: ${DIGEST_INSTRUCTION} is not registered — read it when a job is genuinely new.`);
}

// --- preset selection ---------------------------------------------------------
let selectedSkills = null; // null = every skill in the kit
let preset = null;

// Resolve the default preset even when --for is absent: its manifest config is
// the starter config, and skipping it left the shipped rules unarmed.
preset = resolvePreset(presetsDir, forPreset ?? 'default');
if (preset) {
  selectedSkills = preset.skills;
  if (preset.status === 'experimental') {
    console.warn(
      `\n[experimental] The "${preset.name}" preset is marked experimental: it has not been\n` +
      'validated against a real project. Skills, rules and config may change or be\n' +
      'wrong. Report anything that misleads at\n' +
      'https://github.com/hyperbolictonic/opencode-anti-slop/issues\n'
    );
  }
  console.log(`Preset: ${preset.name} (${preset.status}) — ${preset.description}`);
}
// --- optional reviewers (decided before copying, so the plan is one pass) ------
const reviewers = await chooseReviewers({ reviewModel, goatModel, dryRun, flags });
const wantReviewer = reviewers.wantReviewer;
const chosenModel = reviewers.chosenModel;
goatModel = reviewers.goatModel;

// --- kit-owned files -----------------------------------------------------------
// Each skill is its own tree so the summary names it; commands are individual
// files so a repo-local command (design-ui.md) is never touched.
const skillsSrc = path.join(kitRoot, '.opencode', 'skills');
const skillsDest = path.join(target, '.opencode', 'skills');
const commandsSrc = path.join(kitRoot, '.opencode', 'commands');
const agentsSrc = path.join(kitRoot, '.opencode', 'agents');
const trees = [];

for (const entry of readdirSync(skillsSrc, { withFileTypes: true })) {
  if (!entry.isDirectory() || !existsSync(path.join(skillsSrc, entry.name, 'SKILL.md'))) continue;
  if (selectedSkills && !selectedSkills.has(entry.name)) continue;
  trees.push({
    label: `.opencode/skills/${entry.name}`,
    srcDir: path.join(skillsSrc, entry.name),
    destRel: `.opencode/skills/${entry.name}`,
  });
}
if (selectedSkills) {
  for (const name of selectedSkills) {
    if (!trees.some((tree) => tree.destRel === `.opencode/skills/${name}`)
      && !existsSync(path.join(preset?.skillsDir ?? '', name, 'SKILL.md'))) {
      console.error(`[warn] preset listed skill "${name}" but the kit does not ship it — skipped.`);
    }
  }
}
// A preset can ship its own skills in presets/<name>/skills/<skill>/SKILL.md.
// They are installed after the kit skills, so a preset skill deliberately
// overrides a same-named kit skill (the later tree claims the path first).
if (preset?.skillsDir && existsSync(preset.skillsDir)) {
  console.log(`[preset] installing preset-local skills from ${path.relative(kitRoot, preset.skillsDir)}`);
  for (const entry of readdirSync(preset.skillsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(path.join(preset.skillsDir, entry.name, 'SKILL.md'))) {
      trees.push({
        label: `.opencode/skills/${entry.name} (preset)`,
        srcDir: path.join(preset.skillsDir, entry.name),
        destRel: `.opencode/skills/${entry.name}`,
      });
    }
  }
}

trees.push({ label: 'scripts/anti-slop', srcDir: path.join(kitRoot, 'scripts', 'anti-slop'), destRel: 'scripts/anti-slop' });

const files = [];
for (const entry of readdirSync(commandsSrc, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
  files.push({
    label: `.opencode/commands/${entry.name}`,
    rel: `.opencode/commands/${entry.name}`,
    src: path.join(commandsSrc, entry.name),
  });
}
const templateSrc = path.join(kitRoot, 'templates', 'anti-slop-ci.yml');
if (existsSync(templateSrc)) {
  files.push({ label: '.github/workflows/anti-slop.yml', rel: '.github/workflows/anti-slop.yml', src: templateSrc });
}

// Retire kit-owned agent files from earlier versions, even when review is off:
// two reviewers side by side is confusing either way.
const agentsDest = path.join(target, '.opencode', 'agents');
for (const retired of ['deslop-reviewer.md']) {
  const stale = path.join(agentsDest, retired);
  if (existsSync(stale) && !dryRun) {
    rmSync(stale);
    console.log(`[retire] ${path.join('.opencode', 'agents', retired)} (replaced by code-reviewer.md)`);
  }
}

files.push(...agentFiles(agentsSrc, { wantReviewer, goatModel }));

mkdirSync(path.join(target, '.opencode'), { recursive: true });
const result = installKitFiles({
  target,
  version: kitPackage.version,
  trees,
  files,
  flags: { force, keepLocal, dryRun, upgrading },
});

if (dryRun) {
  console.log('[plan] dry run: nothing was written. Re-run without --dry-run to apply.');
  process.exit(0);
}

// A pinned reviewer model is a local choice, not a kit edit: record the hash of
// the file as installed so the next upgrade does not report it as edited.
const reviewerEntry = result.entries.find((entry) => entry.rel === '.opencode/agents/code-reviewer.md');
const reviewerKept = reviewerEntry && (reviewerEntry.action === 'keep' || reviewerEntry.action === 'conflict');
if (reviewerKept) {
  // The repo owns this file now; editing it here would undo the edit the
  // upgrade just protected. Say so instead.
  console.log('[note] code-reviewer.md kept your local edits; --review-model not applied — set "model:" yourself if needed.');
} else if (wantReviewer && chosenModel) {
  const reviewerFile = path.join(agentsDest, 'code-reviewer.md');
  if (existsSync(reviewerFile)) {
    const text = readFileSync(reviewerFile, 'utf8');
    const withModel = modelText(text, chosenModel);
    writeFileSync(reviewerFile, withModel);
    result.manifest.files['.opencode/agents/code-reviewer.md'] = hashOf(reviewerFile);
    writeManifest(target, result.manifest);
    console.log(`[ok] code-reviewer installed (model: ${chosenModel})`);
  }
} else if (wantReviewer) {
  console.log('[ok] code-reviewer installed (model: inherited from the session)');
  console.log('    Invoke it deliberately with /review — it costs tokens only when used.');
} else {
  console.log('[skip] optional code reviewer — review.enabled will be false in the starter config');
}

// The on-call reviewer: installed only when asked for, and pinned to the model
// the user chose. It runs when invoked, never on a schedule.
const goatEntry = result.entries.find((entry) => entry.rel === '.opencode/agents/goat-code-reviewer.md');
if (goatModel && goatEntry) {
  const goatFile = path.join(agentsDest, 'goat-code-reviewer.md');
  const kept = goatEntry.action === 'keep' || goatEntry.action === 'conflict';
  if (kept) {
    console.log('[note] goat-code-reviewer.md kept your local edits; the model was not changed.');
  } else if (goatModel !== 'inherit' && existsSync(goatFile)) {
    const text = readFileSync(goatFile, 'utf8');
    const withModel = modelText(text, goatModel);
    writeFileSync(goatFile, withModel);
    result.manifest.files['.opencode/agents/goat-code-reviewer.md'] = hashOf(goatFile);
    writeManifest(target, result.manifest);
    console.log(`[ok] goat-code-reviewer installed (model: ${goatModel}) - on call, costs tokens only when invoked.`);
  } else {
    console.log('[ok] goat-code-reviewer installed (model: inherited from the session) - on call.');
  }
  console.log('    Invoke it deliberately: @goat-code-reviewer review the diff against <base>.');
}

// --- install marker ------------------------------------------------------------
// Record what was installed so /upgrade can tell whether the repo is behind.
// Written LAST, after every kit-owned copy: the marker is the completion stamp,
// not an aspiration. Stamping it before the copies is how 0.6.0 could leave a
// repo marked 0.6.1 whose gate scripts were still 0.5.0.
writeFileSync(markerPath, `${JSON.stringify({ version: kitPackage.version, context: contextMode }, null, 2)}\n`);
console.log(`[ok] kit ${kitPackage.version} installed (scripts/anti-slop/kit-version.json)`);

// --- starter config -----------------------------------------------------------
// Scaffold anti-slop.config.json when the target has none, so the tuning
// surface exists from day one. A preset's manifest config takes precedence
// per section; JSON has no comments, so the reasoning for starter rules is
// printed in the manual steps below.
const configScaffold = writeStarterConfig({ target, preset, wantReviewer, mergeStarterConfig });
const configDest = configScaffold.path;
if (configScaffold.created) {
  console.log(`[ok] ${configDest} (starter — tune ignore lists to your framework's declarative files)`);
}
printExtraGatesNote(configDest);

// The agent files are skipped when review was declined, but an existing config
// is never rewritten. Say where the switch lives rather than leaving a repo
// that thinks review is off while `review-scope` still proposes it.
if (!wantReviewer) {
  let reviewCfg = null;
  try {
    reviewCfg = JSON.parse(readFileSync(configDest, 'utf8')).review ?? null;
  } catch { /* absent or unparsable: the note below still applies */ }
  if (!reviewCfg || reviewCfg.enabled !== false) {
    console.log(
      '[note] existing anti-slop.config.json kept as-is — set "review": { "enabled": false } to switch the optional reviewer off for this repo',
    );
  }
}

// --- manual steps -----------------------------------------------------------
/**
 * Register the generated inventory as an OpenCode instruction so every session
 * starts with it: "what already exists" must be in context, not a file the
 * agent has to remember to open. Creates opencode.json when absent; otherwise
 * merges the entry into an existing `instructions` array without touching any
 * other key. An unparsable config is left alone (manual step below).
 */
function ensureOpencodeInstructions(target, mode) {
  const file = path.join(target, 'opencode.json');
  const entry = DIGEST_INSTRUCTION;
  if (!existsSync(file)) {
    writeFileSync(
      file,
      `${JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        ...(mode === 'lean' ? {} : { instructions: [entry] }),
        // Filing a public issue is a human decision: the harness asks before
        // any issue is created or commented on, so an agent cannot do it alone.
        permissions: [
          { action: 'shell', resource: 'gh issue create*', effect: 'ask' },
          { action: 'shell', resource: 'gh issue comment*', effect: 'ask' },
        ],
      }, null, 2)}\n`,
    );
    console.log(
      mode === 'lean'
        ? `[ok] ${file} (lean: no always-on digest; gh issue create/comment require approval)`
        : `[ok] ${file} (registers ${entry}; gh issue create/comment require approval)`,
    );
    return;
  }
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[warn] ${file} is not valid JSON (${err.message}); add "${entry}" to "instructions" manually.`);
    return;
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    console.warn(`[warn] ${file} is not a JSON object; add "${entry}" to "instructions" manually.`);
    return;
  }
  const instructions = Array.isArray(config.instructions) ? config.instructions : [];
  if (mode === 'lean') {
    if (!instructions.includes(entry)) {
      console.log(`[ok] ${file} (lean: ${entry} is not registered)`);
      return;
    }
    config.instructions = instructions.filter((item) => item !== entry);
    writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
    console.log(`[ok] ${file} (lean: removed ${entry} from instructions — it is read on demand)`);
    return;
  }
  if (instructions.includes(entry)) {
    console.log(`[ok] ${file} already registers ${entry}`);
    return;
  }
  config.instructions = [...instructions, entry];
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`[ok] ${file} (added ${entry} to instructions)`);
}

ensureOpencodeInstructions(target, contextMode);

// --- .gitignore ---------------------------------------------------------------
ensureGitignore(target);

// --- embeddings (after .gitignore: the choice is written to an ignored file) ----
await offerEmbeddings({ target, choice: embeddings }).catch((err) => console.warn(`[warn] embeddings not set up: ${err.message}`));

// --- manual steps -------------------------------------------------------------
reportDirtyKit(target, result.manifest.files, kitPackage.version, { dryRun, upgrading });
printManualSteps(target, contextMode);

// --- optional hooks ------------------------------------------------------------
refreshHooks({ wantHooks, target, kitRoot });
