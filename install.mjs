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
 * Then prints the manual setup steps that cannot be safely automated
 * (AGENTS.md snippet, opencode.json instructions, package.json scripts,
 * ESLint setup). --hooks also installs the git pre-commit gate when the
 * target is a git repo.
 *
 * Usage:
 *   npx opencode-anti-slop [target-dir] [--for <preset>] [--force] [--hooks]
 *   node install.mjs [target-repo-dir] [--for <preset>] [--force] [--hooks]
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { availablePresetNames, resolvePreset, mergeStarterConfig } from './presets/resolve.mjs';

const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const presetsDir = path.join(kitRoot, 'presets');

function printHelp() {
  const names = ['default', ...availablePresetNames(presetsDir)]
    .filter((v, i, a) => a.indexOf(v) === i);
  console.log([
    'Usage: npx github:hyperbolictonic/opencode-anti-slop [target-dir] [--for <preset>] [--force] [--hooks] [--review-model <provider/model>] [--no-reviewer]',
    '',
    '  target-dir      defaults to the current directory',
    `  --for           install a framework preset (available: ${names.join(', ')})`,
    '  --force         overwrite kit files that already exist in the target',
    '  --hooks         also install the git pre-commit gate (requires .git)',
    '  --review-model  model for the optional deslop-reviewer subagent (default: inherit the session model)',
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

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--for') {
    forPreset = argv[++i];
    if (!forPreset || forPreset.startsWith('--')) {
      fail('--for requires a preset name.');
    }
  } else if (a === '--review-model') {
    reviewModel = argv[++i];
    if (!reviewModel || reviewModel.startsWith('--')) {
      fail('--review-model requires a provider/model value (e.g. anthropic/claude-sonnet-5-5).');
    }
  } else if (a === '--force' || a === '--hooks' || a === '--no-reviewer') {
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
const target = path.resolve(targetArg ?? process.cwd());

if (!existsSync(target) || !statSync(target).isDirectory()) {
  console.error(`Target directory not found: ${target}`);
  process.exit(1);
}
if (kitTarget === target) {
  console.error('Refusing to install the kit into itself. Pass a target directory.');
  process.exit(1);
}

// --- preset selection ---------------------------------------------------------
let selectedSkills = null; // null = every skill in the kit
let preset = null;

if (forPreset) {
  preset = resolvePreset(presetsDir, forPreset);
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
}

const copyOverwrite = (src, dest) => {
  if (existsSync(dest) && !force) {
    console.error(`[skip] ${dest} already exists (use --force to overwrite)`);
    return false;
  }
  cpSync(src, dest, { recursive: true });
  console.log(`[ok] ${dest}`);
  return true;
};

// --- skills -----------------------------------------------------------------
const skillsSrc = path.join(kitRoot, '.opencode', 'skills');
const skillsDest = path.join(target, '.opencode', 'skills');
mkdirSync(skillsDest, { recursive: true });

for (const entry of readdirSync(skillsSrc, { withFileTypes: true })) {
  if (!entry.isDirectory() || !existsSync(path.join(skillsSrc, entry.name, 'SKILL.md'))) continue;
  if (selectedSkills && !selectedSkills.has(entry.name)) continue;
  copyOverwrite(path.join(skillsSrc, entry.name), path.join(skillsDest, entry.name));
}
if (selectedSkills) {
  for (const name of selectedSkills) {
    if (!existsSync(path.join(skillsDest, name, 'SKILL.md'))) {
      console.error(`[warn] preset listed skill "${name}" but the kit does not ship it — skipped.`);
    }
  }
}

// --- preset-local skills -------------------------------------------------------
// A preset can ship its own skills in presets/<name>/skills/<skill>/SKILL.md.
// They are installed in addition to the kit skills, after them, so a preset
// skill may deliberately override a same-named kit skill. Namespacing preset
// skills by framework (e.g. juce-audio-thread) is the documented convention.
if (preset?.skillsDir && existsSync(preset.skillsDir)) {
  console.log(`[preset] installing preset-local skills from ${path.relative(kitRoot, preset.skillsDir)}`);
  for (const entry of readdirSync(preset.skillsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(path.join(preset.skillsDir, entry.name, 'SKILL.md'))) {
      copyOverwrite(path.join(preset.skillsDir, entry.name), path.join(skillsDest, entry.name));
    }
  }
}

// --- scripts ----------------------------------------------------------------
const scriptsSrc = path.join(kitRoot, 'scripts', 'anti-slop');
const scriptsDest = path.join(target, 'scripts', 'anti-slop');
mkdirSync(path.dirname(scriptsDest), { recursive: true });
copyOverwrite(scriptsSrc, scriptsDest);

// Record what was installed so /upgrade can tell whether the repo is behind.
// The kit's own scripts directory never carries this file.
const kitPackage = JSON.parse(readFileSync(path.join(kitRoot, 'package.json'), 'utf8'));
writeFileSync(
  path.join(scriptsDest, 'kit-version.json'),
  `${JSON.stringify({ version: kitPackage.version }, null, 2)}\n`,
);
console.log(`[ok] kit ${kitPackage.version} installed (scripts/anti-slop/kit-version.json)`);

// --- CI workflow template -----------------------------------------------------
const templateSrc = path.join(kitRoot, 'templates', 'anti-slop-ci.yml');
const templateDest = path.join(target, '.github', 'workflows', 'anti-slop.yml');
if (existsSync(templateSrc)) {
  mkdirSync(path.dirname(templateDest), { recursive: true });
  copyOverwrite(templateSrc, templateDest);
}

// --- commands ----------------------------------------------------------------
// Copy command FILES individually so a pre-existing commands dir doesn't nest
// (dir-into-dir copy would produce commands/commands/x.md → /commands/x).
const commandsSrc = path.join(kitRoot, '.opencode', 'commands');
const commandsDest = path.join(target, '.opencode', 'commands');
mkdirSync(commandsDest, { recursive: true });
for (const entry of readdirSync(commandsSrc, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.md')) {
    copyOverwrite(path.join(commandsSrc, entry.name), path.join(commandsDest, entry.name));
  }
}

// --- reviewer agent (optional; dormant until invoked) --------------------------
let wantReviewer = !flags.has('--no-reviewer');
let chosenModel = reviewModel;

// Ask once at a terminal; CI and piped runs never block. A team that already
// has its own review system answers n here (or passes --no-reviewer).
if (!flags.has('--no-reviewer') && process.stdin.isTTY && process.stdout.isTTY) {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const enable = (await rl.question(
    'Install the optional independent code reviewer? Tokens are spent only when it runs. [Y/n] ',
  )).trim().toLowerCase();
  if (enable === 'n' || enable === 'no') wantReviewer = false;
  if (wantReviewer && !chosenModel) {
    const answer = (await rl.question(
      'Reviewer model (provider/model, Enter = inherit from the session): ',
    )).trim();
    if (answer) chosenModel = answer;
  }
  rl.close();
}

// Retire kit-owned agent files from earlier versions, even when review is off:
// two reviewers side by side is confusing either way.
const agentsDest = path.join(target, '.opencode', 'agents');
for (const retired of ['deslop-reviewer.md']) {
  const stale = path.join(agentsDest, retired);
  if (existsSync(stale)) {
    rmSync(stale);
    console.log(`[retire] ${path.join('.opencode', 'agents', retired)} (replaced by code-reviewer.md)`);
  }
}

if (wantReviewer) {
  const agentsSrc = path.join(kitRoot, '.opencode', 'agents');
  if (existsSync(agentsSrc)) {
    mkdirSync(agentsDest, { recursive: true });

    for (const entry of readdirSync(agentsSrc, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      copyOverwrite(path.join(agentsSrc, entry.name), path.join(agentsDest, entry.name));
    }

    const reviewerFile = path.join(agentsDest, 'code-reviewer.md');
    if (chosenModel && existsSync(reviewerFile)) {
      const text = readFileSync(reviewerFile, 'utf8');
      const withModel = /^model:/m.test(text)
        ? text.replace(/^model:.*$/m, `model: ${chosenModel}`)
        : text.replace(/^---\r?\n/, (m) => `${m}model: ${chosenModel}\n`);
      writeFileSync(reviewerFile, withModel);
      console.log(`[ok] code-reviewer installed (model: ${chosenModel})`);
    } else {
      console.log('[ok] code-reviewer installed (model: inherited from the session)');
    }
    console.log('    Invoke it deliberately with /review — it costs tokens only when used.');
    console.log('    reuse-guru is installed too (experimental); /reuse uses the reuse.guruModels chain.');
  }
} else {
  console.log('[skip] optional code reviewer — review.enabled will be false in the starter config');
}

// --- starter config -----------------------------------------------------------
// Scaffold anti-slop.config.json when the target has none, so the tuning
// surface exists from day one. A preset's manifest config takes precedence
// per section; JSON has no comments, so the reasoning for starter rules is
// printed in the manual steps below.
const configDest = path.join(target, 'anti-slop.config.json');
if (!existsSync(configDest)) {
  const base = {
    duplicates: { src: 'src', minTokens: 50, threshold: 3, ignore: [] },
    modularity: { src: 'src', maxFileLines: 500, maxFunctionLines: 80, maxClassMethods: 10 },
    docs: { src: 'src', ignorePaths: [], ignoreExports: [] },
    imports: { deny: [] },
    affordances: { src: 'src', reportPath: 'docs/AFFORDANCES.md', allow: [] },
    uiGuidelines: { src: 'src', rules: {} },
    review: { enabled: wantReviewer },
  };
  const merged = mergeStarterConfig(base, preset?.config ?? null);
  if (preset?.extensions) {
    merged.scan = { extensions: preset.extensions };
  }
  writeFileSync(configDest, `${JSON.stringify(merged, null, 2)}\n`);
  console.log(`[ok] ${configDest} (starter — tune ignore lists to your framework's declarative files)`);
}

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
function ensureOpencodeInstructions(target) {
  const file = path.join(target, 'opencode.json');
  const entry = 'docs/COMPONENT_INDEX.digest.md';
  if (!existsSync(file)) {
    writeFileSync(
      file,
      `${JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        instructions: [entry],
        // Filing a public issue is a human decision: the harness asks before
        // any issue is created or commented on, so an agent cannot do it alone.
        permissions: [
          { action: 'shell', resource: 'gh issue create*', effect: 'ask' },
          { action: 'shell', resource: 'gh issue comment*', effect: 'ask' },
        ],
      }, null, 2)}\n`,
    );
    console.log(`[ok] ${file} (registers ${entry}; gh issue create/comment require approval)`);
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
  if (instructions.includes(entry)) {
    console.log(`[ok] ${file} already registers ${entry}`);
    return;
  }
  config.instructions = [...instructions, entry];
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`[ok] ${file} (added ${entry} to instructions)`);
}

ensureOpencodeInstructions(target);

// --- .gitignore ---------------------------------------------------------------
// Keys and the model cache must never be committed. Respect an existing file:
// append only the missing entries, never rewrite or duplicate.
const IGNORE_ENTRIES = ['anti-slop.local.json', '.anti-slop/'];

function ensureGitignore(dir) {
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

ensureGitignore(target);

console.log(`
Manual setup in ${target} (one-time):

1. AGENTS.md — add:
   ${'```markdown'}
   ## Anti-slop skills
   - Before creating any new component, hook, or utility: load the \`reuse-before-create\` skill.
   - When building/refactoring React UI: load \`react-composition-patterns\`.
   - When touching state/effects/memo/context: load \`react-state-and-effects\`.
   - Before marking any coding task complete: run the \`verify-clean-code\` checklist.
   - A cited blocker is a claim: reproduce it before acting (\`verify-claims\`) — no
     \`--no-verify\`, no weakened gate, no fix for an unverified "bug".
   - Before adding a file, export or dependency: state the job in user terms and run
     \`node scripts/anti-slop/find-reuse.mjs "<job>"\`; extend a match or say why it is new.
     Every new dialog/view/pane/sheet also needs \`@surface <capability> - <summary>\`.
     A component that implements a drag, split, tab strip, modal or menu owns it with
     \`@affordance <capability> - <summary>\`; if an owner already exists, reuse it.
   - When adding or extending a feature: load \`feature-architecture\`; keep it additive
     (one slice + one registration) and reversible, with characterisation tests for any
     changed behaviour.
   ${'```'}

2. package.json scripts:
   ${'```json'}
   "scripts:anti-slop": {
     "index": "node scripts/anti-slop/generate-component-index.mjs",
     "dupes": "node scripts/anti-slop/check-duplicates.mjs",
     "surfaces": "node scripts/anti-slop/check-surfaces.mjs",
     "find:surface": "node scripts/anti-slop/check-surfaces.mjs --find",
     "affordances": "node scripts/anti-slop/check-affordances.mjs",
      "ui:guidelines": "node scripts/anti-slop/check-ui-guidelines.mjs",
     "reuse": "node scripts/anti-slop/find-reuse.mjs",
     "reuse:scope": "node scripts/anti-slop/reuse-scope.mjs"
   }
   ${'```'}
   (flatten to plain keys if you prefer: "index:components", "check:dupes")

3. ESLint: enable eslint-plugin-react-hooks (and the React Compiler eslint
   plugin if the project uses the compiler) so hook misuse fails in the linter.
   Consider ignoring the vendored gate scripts from your repo lint:
   \`{ ignores: ['scripts/anti-slop/**'] }\` in eslint.config — they are
   self-linted by this kit's own CI.

4. Generate the first inventory:  node scripts/anti-slop/generate-component-index.mjs
   Generate the surface catalog:   node scripts/anti-slop/check-surfaces.mjs --write
   Generate the affordance ledger: node scripts/anti-slop/check-affordances.mjs --write
   Untagged gestures, advisory:    node scripts/anti-slop/check-affordances.mjs --candidates
   UI guidelines (warn-first):     node scripts/anti-slop/check-ui-guidelines.mjs
   Per-rule opt-in: anti-slop.config.json "uiGuidelines": { "rules": { "ui.outline-none": "error" } }
   Adopt on an existing repo:       node scripts/anti-slop/check-ui-guidelines.mjs --update-baseline
   Existing repo with untagged dialogs? Grandfather them once:
   node scripts/anti-slop/check-surfaces.mjs --update-baseline
   UI built from .ts/HTML instead of JSX? Find the entry points first:
   node scripts/anti-slop/check-surfaces.mjs --candidates
   Add --classify to filter non-UI candidates with a model (cached in .anti-slop/,
   which belongs in .gitignore).
   Experimental reuse finder:      node scripts/anti-slop/find-reuse.mjs "<job>"
   Dead exports (nothing imports):  node scripts/anti-slop/find-reuse.mjs --unused
   (--list adds a usage tier per export: shared 2+, local 1, unused 0.)
   Without OpenCode Go, keys go in anti-slop.local.json (gitignored):
   { "reuse": { "apiKey": "..." } }

5. Git gates (recommended):  git init && node scripts/anti-slop/install-hooks.mjs
   - pre-commit: modularity + docs on staged files (blocking), duplicate/import reports
   - pre-push: full duplicate + import gates + lint/typecheck/test via run-project-checks
   - /audit-ui in OpenCode produces a prioritized refactor plan from the same checks

6. Layer direction (imports.deny): the import gate detects cycles out of the box;
   it enforces layer direction once you declare rules in anti-slop.config.json.
   Starter rules to adapt (paths must match your layout):

   "imports": { "deny": [
     { "from": "src/components/**", "forbid": "src/collections/**" },
     { "from": "src/app/**", "forbid": "src/collections/**" },
     { "from": "src/access/**", "forbid": "src/app/**" }
   ] }

   With no rules the gate prints a cycles-only notice so a green result is never
   mistaken for full architectural enforcement.

Found a flaw in the anti-slop system itself - a misleading rule, a gate false
positive/negative, a broken installer or preset? (Not this project's own code.)
Ask your human to file it at the kit's queue, with the command and output:
https://github.com/hyperbolictonic/opencode-anti-slop/issues
`);

// --- optional hooks ------------------------------------------------------------
if (wantHooks) {
  if (!existsSync(path.join(target, '.git'))) {
    console.error('[skip] --hooks requested but no .git directory in target; run git init first.');
  } else {
    const { spawnSync } = await import('node:child_process');
    const hookScript = path.join(scriptsDest, 'install-hooks.mjs');
    if (existsSync(hookScript)) {
      const res = spawnSync(process.execPath, [hookScript], { stdio: 'inherit', cwd: target });
      if (res.error) console.error(`[warn] hook installer failed: ${res.error.message}`);
    }
  }
}
