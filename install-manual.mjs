/**
 * install-manual.mjs
 *
 * The one-time setup the installer cannot do for you: the AGENTS.md block,
 * package scripts, lint wiring, baseline commands and hook advice. Kept apart
 * from install.mjs so the copy logic stays readable and this text can grow
 * without pushing the installer over the file budget.
 *
 * The text is split into sections rather than one 87-line template literal:
 * a single function that long trips the function line budget, and the fix is a
 * smaller function, never a bigger budget.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Step 1: the protocol block to paste into AGENTS.md. */
const AGENTS_SECTION = `1. AGENTS.md — add:
   ${'```markdown'}
   ## Anti-slop skills
   <!-- anti-slop:protocol v1 — keep this line; upgrade-check looks for it -->
   - Before creating any new component, hook, or utility: load the \`reuse-before-create\` skill.
   - When building/refactoring React UI: load \`react-composition-patterns\`.
   - When touching state/effects/memo/context: load \`react-state-and-effects\`.
   - Before marking any coding task complete: run the \`verify-clean-code\` checklist.
   - A cited blocker is a claim: reproduce it before acting (\`verify-claims\`) — no
     \`--no-verify\`, no weakened gate, no fix for an unverified "bug".
   - Before adding a file, export or dependency: state the job in user terms and run
     \`node scripts/anti-slop/find-reuse.mjs "<job>"\`; extend a match or say why it is new.
   - Before writing a spec for a new surface/capability: run
     \`find-reuse.mjs --preflight "<job>"\` and record \`@reuse verdict=… best=…\` in the
     spec header. Weak overlap is \`ambiguous\`, never a confident \`new\`.
     Every new dialog/view/pane/sheet also needs \`@surface <capability> - <summary>\`.
     A component that implements a drag, split, tab strip, modal or menu owns it with
     \`@affordance <capability> - <summary>\`; if an owner already exists, reuse it.
   - When adding or extending a feature: load \`feature-architecture\`; keep it additive
     (one slice + one registration) and reversible, with characterisation tests for any
     changed behaviour.
   - Verification is once per change set: \`node scripts/anti-slop/run-gates.mjs\` before
     committing (or \`npm run gates\` where defined), not after every edit. It is a no-op
     on an unchanged tree, and one batched command rather than ten.
   - Before marking a change complete: run
     \`node scripts/anti-slop/review-scope.mjs --base <base>\`. When it says
     \`[review] needed\`, launch the \`code-reviewer\` subagent via \`/review <base>\` when
     \`review.autonomy\` is \`auto\`, or propose \`/review <base>\` once and wait when it is
     \`ask\` (the default). Report its verdict unchanged. When \`release.enabled\` is true,
     record an accepted verdict on the current tree with
     \`node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0\`
     before tagging so the tag push passes \`release-review\`. Skip when the repo has its
     own review protocol (\`review.enabled: false\`). Review is advisory and never blocks;
     the gates are the only failing check.
   - After installing or upgrading the kit: load \`anti-slop-setup\` and canary the
     gates before trusting a green run; finish with
     \`node scripts/anti-slop/upgrade-check.mjs --doctor\`.
   - Run it on a settled tree: a gate run that overlaps an editor gets no verdict
     ("tree changed during the run"), not a red. Commit a kit upgrade as one commit
     before the next upgrade; uncommitted kit files read as local edits.

   ## Cost: where work runs
   The session's whole context is re-sent on every turn, so a mechanical turn in a long
   chat is expensive whatever it returns.
   - Cost order: (1) the model's cached-read price, (2) context per request, (3) gate
     runs and output flags. Cached read varies ~4.5x between models while input and
     output are close; everything in (3) is third-order. Choose the model and trim the
     context before optimising a gate.
   - Delegate only when it is cheaper. Price a turn from the usage export
     (GET /console/api/v2/usage/export?range=30d, sum cost_usd / tokens), not from list
     prices: a measured 330k turn is ~$0.003, while a fresh subagent's 20k cold start is
     ~$0.0024 — a whole warm turn by itself. Break-even is ~2.2 turns at 330k, more in a
     smaller context. Below that, do it here.
   - Model choice is the cached-read price, not the input price: one model can bill 4.5x
     another purely on cached read while input and output are close.
   - Exception: bulk reads and greps. Their output sits in this context and is re-read
     on every later turn; a subagent's reads die with it. Delegate those, and cap what
     it may read.
   - Caches expire in 5 minutes (a 1-hour tier exists). A turn after an idle gap re-bills
     the cached prefix at input price — at 330k about $0.04, roughly 13x a normal turn.
     A fresh subagent or chat is cold by definition, and one that runs past that window
     can cost more than it saves: keep working here while it runs.
   - Keep decisions, design, judging a subagent's result and anything needing this
     conversation here. If the brief needs this conversation, it is not mechanical; if
     the report must be long, cap it ("failures only, under 20 lines").
   - <!-- anti-slop:roles v1 --> Read-only is a role: reviewer, plan-reviewer and
     triage agents deny edits. The session doing the work keeps them — a
     read-only coordinator turns a one-line edit into brief + run + review,
     which loses at one-turn jobs. The kit's test for this only covers the
     kit's own agents; nothing enforces it in your repo.
   ${'```'}

`;

/** Step 2: the npm script aliases for the gates. */
const SCRIPTS_SECTION = `2. package.json scripts:
   ${'```json'}
   "scripts:anti-slop": {
     "gates": "node scripts/anti-slop/run-gates.mjs",
     "context": "node scripts/anti-slop/measure-context.mjs",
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

`;

/** Steps 3-6: lint wiring, baseline commands, hooks, layer rules. */
const WORKFLOW_SECTION = `3. ESLint: enable eslint-plugin-react-hooks (and the React Compiler eslint
   plugin if the project uses the compiler) so hook misuse fails in the linter.
   Consider ignoring the vendored gate scripts from your repo lint:
   \`{ ignores: ['scripts/anti-slop/**'] }\` in eslint.config — they are
   self-linted by this kit's own CI.

4. Generate the first inventory:  node scripts/anti-slop/generate-component-index.mjs
   Generate the surface catalog:   node scripts/anti-slop/check-surfaces.mjs --write
   Generate the affordance ledger: node scripts/anti-slop/check-affordances.mjs --write
   Untagged gestures, advisory:    node scripts/anti-slop/check-affordances.mjs --candidates
   UI guidelines (armed):          node scripts/anti-slop/check-ui-guidelines.mjs
   The starter config sets 13 defect rules to "error"; ui.class-list-bulk stays "warn".
   Not applicable here?            set that rule to "off" in anti-slop.config.json
   Adopt an existing repo:         node scripts/anti-slop/check-ui-guidelines.mjs --update-baseline --dry-run
   React churn (advisory):         node scripts/anti-slop/check-react-churn.mjs
   The starter config ships seven reactChurn rules at "warn" (candidates, not a
   mandate to memoize); point reactChurn.src at the UI directory. Promote the rules
   that apply to "error" before --update-baseline (warn-only snapshots nothing).
   Release guard (opt-in):         "release": { "enabled": true } in anti-slop.config.json;
   the pre-push hook runs release-review.mjs for tag pushes and blocks a tag whose
   review-scope change set has no matching record. After code-reviewer returns accept:
   node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0
   Vendored UI kit:  "uiGuidelines": { "ignorePaths": ["**/components/ui/**"] } (shadcn's own dir is auto-detected)
   Existing repo with untagged dialogs? Grandfather them once:
   node scripts/anti-slop/check-surfaces.mjs --update-baseline
   UI built from .ts/HTML instead of JSX? Find the entry points first:
   node scripts/anti-slop/check-surfaces.mjs --candidates
   Add --classify to filter non-UI candidates with a model (cached in .anti-slop/,
   which belongs in .gitignore).
   Experimental reuse finder:      node scripts/anti-slop/find-reuse.mjs "<job>"
   Dead exports (nothing imports):  node scripts/anti-slop/find-reuse.mjs --unused
   (--list adds a usage tier per export: shared 2+, local 1, unused 0.)
   No key is needed when OpenCode is signed in: the session carries the
   credential for embeddings and decision models. Only for CI, another machine
   or a custom endpoint, put a key in anti-slop.local.json (gitignored):
   { "reuse": { "apiKey": "..." } }
   Without OpenCode: node scripts/anti-slop/setup-embeddings.mjs and
   node scripts/anti-slop/setup-decision.mjs list what else this machine can use.

5. Git gates (recommended):  git init && node scripts/anti-slop/install-hooks.mjs
   - pre-commit: modularity + docs on staged files (blocking), duplicate/import reports
   - pre-push: full duplicate + import gates + lint/typecheck/test via run-project-checks
   - /audit-ui produces a prioritized refactor plan from the same checks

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
`;

/** The marker the paste block carries for the read-only role statement. */
const ROLES_MARKER = /<!--\s*anti-slop:roles\b/i;

/** A pasted protocol that wires the review trigger. */
const REVIEW_MARKER = /review-scope|launch the \`?code-reviewer/i;

/**
 * Say once when AGENTS.md exists but carries no reviewer/coordinator statement.
 *
 * `agent-roles.test.mjs` only guards the kit's own agents, so outside this repo
 * the role split is prose — and prose that is absent is invisible. This reports
 * it with the exact line to add, while the adopter is reading the setup output.
 * It never edits AGENTS.md: that file is the repo's own.
 */
function reportMissingRoles(target) {
  const file = path.join(target, 'AGENTS.md');
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  if (ROLES_MARKER.test(text)) return;
  // Pastes from before the marker: the sentence the block has always carried.
  if (/reviewer/i.test(text) && /deny edits/i.test(text)) return;
  console.log(
    '[note] AGENTS.md does not state the read-only role, and nothing in your repo\n' +
      '       enforces it (the kit test is kit-only). Add this line to your kit section:\n' +
      '       <!-- anti-slop:roles v1 --> Read-only is a role: reviewer/plan-reviewer/triage\n' +
      '       agents deny edits; the session doing the work keeps them.',
  );
}

/**
 * Say once when AGENTS.md exists but has no review trigger and the repo has not
 * turned the reviewer off (review.enabled: false = its own review protocol).
 */
function reportMissingReview(target, named) {
  const file = path.join(target, 'AGENTS.md');
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  if (REVIEW_MARKER.test(text)) return;
  try {
    const config = JSON.parse(
      readFileSync(path.join(target, 'anti-slop.config.json'), 'utf8').replace(/^\uFEFF/, ''),
    );
    if (config?.review?.enabled === false) return;
  } catch {
    /* no or unreadable config: still report the missing trigger */
  }
  console.log(named(
    '[note] AGENTS.md has no review trigger, so sessions will not launch code-reviewer\n' +
      '       when review-scope says [review] needed. Add this line to your kit section:\n' +
      '       - Before marking a change complete: run `node scripts/anti-slop/review-scope.mjs --base <base>`.\n' +
      '         When it says `[review] needed`, launch the `code-reviewer` subagent via `/review <base>`\n' +
      '         when `review.autonomy` is `auto`, or propose `/review <base>` once and wait when it is\n' +
      '         `ask` (the default). Report its verdict unchanged. Skip when the repo has its own\n' +
      '         review protocol (`review.enabled: false`).',
  ));
}

/**
 * Print the manual setup steps for `target`. `mode` only adds a note: lean
 * installs read the digest on demand instead of loading it every session. `named`
 * rewrites command names for an agent that calls them something else.
 */
export function printManualSteps(target, mode = 'standard', named = (text) => text) {
  const leanNote = mode === 'lean'
    ? '\nContext mode: lean. The digest is not loaded every session — read\n' +
      'docs/COMPONENT_INDEX.md when a job is genuinely new, and re-run the installer\n' +
      'with --context standard to restore the always-on version.\n'
    : '';
  console.log(`
Manual setup in ${target} (one-time):

${named(`${AGENTS_SECTION}${SCRIPTS_SECTION}${WORKFLOW_SECTION}`)}${leanNote}`);
  reportMissingRoles(target);
  reportMissingReview(target, named);
}
