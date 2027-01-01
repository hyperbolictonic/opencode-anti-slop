# Reference

The long form: installing and upgrading, a full session, how each layer enforces, and
every file in the kit. Start with the [overview](../.github/README.md).

- [Installing and upgrading](#installing-and-upgrading)
- [What a session looks like](#what-a-session-looks-like)
- [The component index](#the-component-index)
- [How enforcement works](#how-enforcement-works)
- [What's inside](#whats-inside)
- [Framework presets](#framework-presets-experimental-mechanism)
- [Tests and self-enforcement](#tests-and-self-enforcement)
- [Reusable vs. project-specific](#reusable-vs-project-specific)
- [Claude Code details](#claude-code-details)
- [More questions](#more-questions)
- [Security practices](#security-practices)
- [Scope and limitations](#scope-requirements-and-limitations)

## Installing and upgrading

**npm >= 11 and installing from GitHub instead of npm?** Use
`npx --allow-git=all github:hyperbolictonic/opencode-anti-slop --hooks`.
The `--allow-git=all` flag is npm's gate for git-hosted packages; older npm
runs without it. An explicit target dir can be passed as the first argument.

**Upgrading:** re-running the same command on a repo that already has
`scripts/anti-slop/kit-version.json` compares the kit-owned files — scripts,
skills, commands, agents and the CI template — **one file at a time**, using
hashes recorded in `scripts/anti-slop/kit-files.json`. An unedited file is
replaced; a file you edited is kept and the new version is written beside it as
`<file>.kit-new`; a file you deleted comes back. `AGENTS.md`, `opencode.json`
and `anti-slop.config.json` are still left alone. Re-running with the same
version reports nothing and changes nothing.

`--force` restores the old clobber-everything behaviour, `--keep-local` keeps
edits without writing `.kit-new` copies, and `--dry-run` reports the plan and
writes nothing.

**Your first upgrade from 0.6.x has no hashes to compare**, so that one still
replaces kit-owned files as before — but it copies what it replaces to
`.anti-slop/pre-upgrade/` and says so. From then on edits are preserved.

**Always-on prose:** `--context lean` stops registering the component digest as
an instruction (it is read on demand) and writes it compactly. It changes no
gate. The mode is recorded in `kit-version.json`, so a plain reinstall keeps
it; `--context standard` restores the verbose set.

Manual equivalent (clone first, no npm involvement):

```sh
git clone https://github.com/hyperbolictonic/opencode-anti-slop.git
node opencode-anti-slop/install.mjs path/to/your-project
node scripts/anti-slop/generate-component-index.mjs   # in your project
```

Requires Node >= 18 and git. No npm dependencies — the kit installs clean into
any project. It writes `opencode.json` (creating it, or merging the entry into
an existing config) so `docs/COMPONENT_INDEX.digest.md` is loaded into every session —
the inventory is only a reuse mechanism if the agent starts with it. It prints
the steps that cannot be safely automated: an `AGENTS.md` snippet,
`package.json` scripts, and the ESLint hooks plugin.

Skills are auto-discovered by OpenCode from `.opencode/skills/` in the target
repo — no registration needed. They are advertised to the model by their
`description` and load on demand via the `skill` tool. The `/audit-ui` command
arrives with the kit and produces a prioritized refactor plan from the same
deterministic checks.

At a terminal the installer asks which agent to set up and which optional providers
to use. It also asks whether to add the read-only
reviewer (default yes) and whether to add an **on-call expensive reviewer** for
one-off release or security reviews (default no). Answer them with
`--review-model`, `--no-reviewer`, `--goat-reviewer <provider/model>` and
`--no-goat-reviewer`; CI and piped runs never prompt. After installing, load the
`anti-slop-setup` skill: it walks the arming checklist — which gates will be
inert here, one proven semantic call, generated artifacts under `gates.extra`,
CI parity, and a canary per gate — and ends with
`node scripts/anti-slop/upgrade-check.mjs --doctor`.

## What a session looks like

You ask for a feature: *"add a booking history page for clients."* With the
kit installed, the agent does this:

**1. Pre-flight (auto-triggered skill).** Before writing anything, the agent
loads `reuse-before-create`, reads `docs/COMPONENT_INDEX.md`, greps the tree,
and checks `package.json` — by concept, not just by name.

**2. Reuse Plan, stated before code:**

```text
Reuse Plan:
1. Reusing:    layouts/TwoColumnLayout.tsx (sidebar slot for the filters)
2. Reusing:    lib/client-data.ts — getBookingsForClient
3. Extending:  components/carer/ClientFilters.tsx via a new `range` variant prop
4. New:        components/carer/BookingHistoryTable.tsx (colocated; promoted to
               shared only when the portal needs it)
```

No new files beyond what the plan declares. "Nothing new" in the plan and new
files in the diff is defined as a bug in the plan.

**3. Composition rules apply.** The page composes the shared layout with
slots; the table component stays presentational; fetching lives in the
container. If the page re-implemented a layout that exists, the
`layout-composition` skill's rules apply.

**4. End-of-task gate.** The agent runs typecheck, lint, targeted tests, then
the deterministic gates, then regenerates the index if it added shared
exports. The installed `AGENTS.md` protocol also tells sessions to run
`review-scope.mjs --base <base>` before marking a change complete. When it says
`[review] needed`, they launch the `code-reviewer` subagent via `/review <base>`
under `review.autonomy: "auto"`, or propose `/review <base>` once and wait under
the default `ask`. That trigger is skipped when `review.enabled` is `false`
(the repo has its own review protocol).

**5. Commit and push.** The pre-commit hook checks the staged files; the
pre-push hook runs the batched gate subset plus the project's
lint/typecheck/test, then prints an advisory `/review` nudge when
`review-scope` says the change is large or touches a risk path. The nudge never
blocks, and it stays silent otherwise. When `release.enabled` is true, the same
hook runs `release-review.mjs --tag <tag>` for tag pushes only, blocking a tag
whose reviewed tree has no acceptable record; ordinary branch pushes skip it.

The agent uses the same entry point, once per change set:
`node scripts/anti-slop/run-gates.mjs` (or `npm run gates` where the repo defines
it). It
prints one line on success and is a no-op when the tree has not changed since
the last passing run, so a repeated run cannot cost another full verification.

**6. Periodic deep sweep.** `/audit-ui` runs all the checks at high
sensitivity and returns a ranked refactor plan — duplication clusters,
monoliths to split, layout rewrites waiting to happen, undocumented exports.

If the agent skips the pre-flight anyway, the gates catch it at commit — the
layers are independent on purpose.

## The component index

`docs/COMPONENT_INDEX.md` is the kit's central artifact: a generated inventory
of every shared export, which the reuse pre-flight is grounded in.

```markdown
## Components (47)

| File | Export | When to use |
|---|---|---|
| `components/ui/AppContainer.tsx` | `AppContainer` | Standard width/padding wrapper for every screen |
| `components/ui/PageHeader.tsx` | `PageHeader` | Page title with optional back link and subtitle |
```

- The **"When to use" column comes from the JSDoc** above each export —
  documentation and inventory are the same act, and the docs gate blocks
  commits with undocumented shared exports.
- Agents read this before creating anything; a stale index causes
  duplication, so CI asserts freshness (`--check`) and the docs gate can't
  pass with a stale entry.
- Regeneration is one command; a `## Manual Notes` section survives it.

**Two tiers, because the full index is unbounded.** Every export adds a row,
and the file is loaded into each session — 175 exports is already ~22k
characters (~6k tokens). So the generator also writes
`docs/COMPONENT_INDEX.digest.md`: one line per **module** (bounded by file
count, capped at 120 modules), naming its exports. That digest is what
`opencode.json` loads; the full index stays on disk as the source of truth and
is grepped for descriptions once a shortlist exists. Both files are verified by
`--check`, so neither can go stale.

## How enforcement works

| Layer | Mechanism | Catches |
|---|---|---|
| Skills (model) | Loaded by trigger description before relevant work | Rewritten layouts, cloned components, wrong hook usage, monolith growth — at write time |
| Component index (data) | Regenerated by script; JSDoc feeds the "When to use" column | Duplicating things that already exist because "nothing existed" |
| Duplicates gate (script) | Built-in clone detector fails on duplication above threshold | Duplicates that slip past the model |
| Modularity gate (script) | Size budgets: file >500 lines, function >80, class >10 methods | Monolithic files, god classes/functions |
| Import gate (script) | Cycle detection + configurable `imports.deny` layer rules | Circular dependencies, domain logic importing transport |
| Affordance gate (script) | Components implementing a drag, split, tab strip, modal or menu must own it via `@affordance`; one owner per capability | Two hand-rolled versions of the same gesture |
| UI gate (script) | 14 source-decidable accessibility/interaction rules; the starter config ships them at `error` | Focus rings removed, `transition-all`, unlabeled icon buttons, blocked paste, disabled zoom, hardcoded locales |
| React churn gate (script) | 7 warn-first reference/list-churn checks across selectors, Context, `memo` props, effect deps, derived collection chains, heavy non-memo `.map()` rows and per-row derived props; candidate report, not a profiler | Store selectors returning fresh arrays, inline Context values, inline props defeating `memo` (unless it has a custom comparator), unstable effect deps, render-time filter/map chains, heavy unmemoized list rows, per-row derived props |
| Chrome gate (script) | A dialog declares `@chrome <role>`; `chrome.roles` maps each role to the shell that must build it | A second confirm dialog, a modal that bypasses the shared shell |
| Git hooks (target repo) | pre-commit checks staged files only (modularity + docs); pre-push runs full gates | New violations and undocumented exports at commit time without blocking on legacy code |
| ESLint (config, target repo) | `eslint-plugin-react-hooks`, React Compiler rules | Hook dependency errors, redundant memoization |

**The batch says what it did not check.** Each gate reports an arming state —
`armed`, `inert`, `report-only`, `skipped` or `unknown` — and the summary counts
them, so "all gates passed" cannot hide a gate that judged nothing:

```text
[gates] 13 gates: 7 armed (modularity, imports, docs, duplicates, encoding, docs-links, affordances),
        6 inert (class-literals, surfaces, ui-guidelines, react-churn, chrome, baseline-growth),
        0 report-only, 0 skipped, 0 unknown in 2.5s (tree 8722c254).
```

`inert` means the gate had nothing it could judge: no JSX sources, no chrome
contract, no baseline, no UI files under its scan root. `unknown` means a gate
printed no arming line — treated as unknown, never as a pass. `--json` carries
the full map (`state`, `reason`, `scanned` per gate), and `--list --json` reports
what the batch would run without running it.

**A skip fails unless you allow it.** A repo-owned gate that declines to run
(missing dependency, no service) prints `[skip]` and exits 3; both are required,
so a gate that already used exit 3 for a failure keeps failing. The batch then
fails unless that gate is in `gates.allowSkips` or you pass `--allow-skips`.
Skipped gates are left out of the recorded pass state, so an unchanged-tree
rerun cannot inherit a pass it never got. What the batch still cannot tell you is
whether an armed gate *would* fail on a defect — that is what a canary is for
(`anti-slop-setup`, step 5).

Rules of thumb baked into the skills:

- **Rule of Two** — extract a shared abstraction only on the second use (or a
  file over ~150 lines); never clone on the first variation.
- **One skeleton, many fillers** — pages with the same structure share one
  layout template via slots; they differ in sub-components, not markup.
- **Monoliths are defects** — one responsibility per module; ports & adapters
  with injected dependencies; size budgets enforced by the gate.
- **Composition before Context** — slots/`children` before creating a Context.
- **Effects only for external sync** — derived state during render, events in
  handlers, data via the project's fetching library.
- **No threshold weakening** — fix the duplication/monolith, don't tune the check.

## What's inside

```
.opencode/skills/
  anti-slop-setup/              Install-time arming: name the gates that will be
                                inert before enabling them, prove one semantic
                                call, gate generated artifacts under gates.extra,
                                wire CI parity, canary every gate, and record the
                                result with upgrade-check --doctor. Includes how
                                to write a repo-owned gate.
  reuse-before-create/          Mandatory pre-flight: search inventory + package.json
                                before creating ANY new file. Rule of Two, extend
                                don't clone, adapter pattern for external services.
  layout-composition/           Pages with the same structure share ONE skeleton
                                (2-column, dashboard, settings) filled via slots;
                                page-specific widgets are sub-components.
  react-composition-patterns/   Data/UI separation, slots & children over prop
                                drilling, compound components, colocation.
  react-state-and-effects/      useEffect/useMemo/useCallback/Context decision
                                rules with explicit bans and gotchas.
  modular-architecture/         UI and non-UI: single-responsibility modules,
                                ports & adapters with injected dependencies, OO
                                composition, no god files/classes/functions.
                                Includes the decomposition rule, the band-by-domain
                                rule, the 7-point split checklist and the
                                lazy-fix red flags.
  deslopping/                   Existing code is untrusted: treat the previous
                                author's section banners and folder names as
                                claims, re-derive bands from state/consumers/
                                co-change, write a band map, remove fake seams,
                                and apply the redistribution test before any split.
  abstraction-review/           Post-refactor review for duplication that has
                                not happened yet: load-bearing rules left in UI
                                components, structural twins, near-clone triage,
                                incidental vs systemic duplication (N>=3) and
                                the never-relocate-debt baseline rule. Reports
                                with a cost-ranked contract; never auto-extracts.
  verify-clean-code/            End-of-task gate: typecheck -> lint -> tests ->
                                duplicate + modularity + docs checks -> index
                                freshness -> abstraction review for refactors.
  verify-claims/                Reproduce a named blocker, failing hook, issue
                                number or review finding before acting on it;
                                unverified claims are labelled suspected, never
                                used to bypass a gate or weaken a threshold.
  secure-triage/                Vet an outside issue/PR as data: pre-screen,
                                quoted requests, risk, gated paths and a verdict.
                                Reads, never executes; pairs with the read-only
                                secure-triage subagent.
  feature-architecture/         New features stay additive and reversible: slice
                                + contract + one registration, expand/contract,
                                flags with an expiry, characterisation tests.
                                Catches a feature that edits five unrelated
                                modules.

.opencode/commands/
  audit-ui.md                   /audit-ui — prioritized refactor plan built from
                                the deterministic checks (duplication, monoliths,
                                layout reuse, missing docs, misplaced logic).
  delegate.md                   /delegate — decide whether a task is mechanical,
                                write a brief with an acceptance check and a capped
                                report, launch a fresh subagent, then judge the
                                result here. Refuses what needs this conversation.
  deslop.md                     /deslop — evidence-first de-slopping plan: band
                                map, false-band audit, removals, ordered split
                                steps, structural acceptance table. `apply` runs it.
  plan-review.md                /plan-review — read-only review of a plan or issue
                                before coding: blockers, missing prerequisites,
                                sequencing, acceptance gaps, at most 15 lines. Its
                                findings become the PR checklist. Run in main for
                                a two-file change, delegated when it must read.
  preflight.md                  /preflight — the cheap pre-spec reuse check:
                                lexical first (free), embeddings/decision model
                                only on ambiguity, best entry plus up to two
                                alternatives, then `reuse-guru` only when it must
                                read code. Record `@reuse verdict=… best=…` in
                                the spec header.
  review.md                     /review — launches the read-only code-reviewer
                                subagent on the current diff (correctness,
                                security, performance, tests, API surface).
  review-deslop.md              /review-deslop — the same reviewer with a
                                refactor focus: banding, ledger, moved debt.
  reuse.md                      /reuse — EXPERIMENTAL: find-reuse candidates, then
                                the reuse-guru verifies the winner and names the
                                extend path. Configurable model chain, falls back
                                to the session model.
  upgrade.md                    /upgrade — compare the vendored kit with npm,
                                reinstall it, then apply the parts the installer
                                cannot: AGENTS.md protocol, surface baseline, hooks.

.opencode/agents/
  plan-reviewer.md              Read-only subagent for a plan, not a diff: can it
                                be executed? Finds the prerequisite that is missing,
                                the step that only works in another order, and the
                                acceptance criterion nobody can check. Dormant;
                                installed with the reviewer.
  code-reviewer.md              Optional read-only subagent: verdict + ranked
                                findings on any diff, plus de-slop checks when
                                the change is a refactor and CSS/Tailwind slop
                                checks (composing `@utility` classes, layout
                                skeletons, arbitrary values, overrides) when
                                markup or styles change. Dormant — costs tokens
                                only when invoked. The installer asks whether to
                                install it, pins its model with --review-model,
                                or skips it with --no-reviewer.
  secure-triage.md              Read-only subagent for outside reports. Shell
                                is limited to scan-untrusted.mjs, with no network,
                                edits, subagents or Code Mode. Produces the triage
                                report; never acts on the content.
  reuse-guru.md                 EXPERIMENTAL read-only subagent: reads the
                                candidate code, confirms the same user job and
                                returns the extend path. Dormant; /reuse launches
                                it with the reuse.guruModels chain.
  goat-code-reviewer.md         On-call, expensive reviewer for a release, a
                                security boundary or a gate/installer contract.
                                Strictly opt-in: the installer asks, and a
                                default install does not carry it. Pins its model
                                with --goat-reviewer <provider/model>, skips it
                                with --no-goat-reviewer. Dormant - it costs
                                tokens only when invoked deliberately.

scripts/anti-slop/
  lib.mjs                       Shared scanning helpers (walk, stripNoise,
                                tokenize, lineOf, export extraction).
  source-lexer.mjs              Finds comments, strings, regexes, templates and
                                JSX text, so a quote in copy or a regex cannot
                                hide the code after it. lib.mjs renders it.
  cli.mjs                       Shared CLI plumbing (flag parsing, gate
                                bootstrap, path resolution, staged content).
  config.mjs                    Per-repo config: load + loud validation of
                                anti-slop.config.json, scan.extensions.
  baseline.mjs                  Ratchet helpers: baseline load/save/compare
                                and the shared baselineGate flow.
  arming.mjs                    The arming contract: reportArming/parseArming/
                                classifyGate and the batch summary line. States
                                are armed, inert, report-only, skipped, unknown;
                                a gate that prints nothing is unknown, never
                                armed.
  gate-report.mjs               Shared --summary renderer (capRows, printHidden,
                                firstPerKey) for the list-printing gates.
                                Rendering only: never the scan, the severity,
                                the arming line or the exit code.
  rule-config.mjs               Shared rule-table plumbing: warn/error/off
                                severity, rule-id validation and findings
                                reporting, used by the UI and React churn gates.
  rule-gate.mjs                 Shared runner for the rule-table gates: config
                                and flag bootstrap, scan loop, arming state,
                                baseline ratchet, reporting and exit contract.
  catalog-doc.mjs               Shared `--check` and write-guard for the two
                                generated catalogs (docs/SURFACES.md,
                                docs/AFFORDANCES.md): stale/missing fails with
                                the --write command; --write refuses to blank a
                                non-empty table from an empty scan unless --force.
  generate-component-index.mjs  Scans src/ and (re)generates docs/COMPONENT_INDEX.md;
                                pulls each export's "When to use" from its JSDoc.
  check-duplicates.mjs          Copy/paste detector (token-based, zero deps);
                                exits non-zero when duplication exceeds the
                                per-repo threshold.
  check-class-literals.mjs      Design-system drift: normalised className
                                literals repeated 4+ times (the layout skeleton
                                the 50-token clone window cannot see).
  check-surfaces.mjs            Product-surface gate: every dialog/view/pane/
                                sheet declares one capability, and no two
                                surfaces do the same job. `--find` ranks the
                                catalog before a new surface is built;
                                `--candidates` lists likely entry points for
                                .ts/.js/HTML UIs that have no JSX export to match.
  surface-scan.mjs              Token-level export scan shared by the gate and
                                the candidate finder (no line regexes).
  surface-extract.mjs           Source -> surface records: `@surface`/`@primitive`
                                tags plus JSX suffix detection, with the file walk.
  surface-rank.mjs              Offline lexical ranking of the catalog against a
                                plain-language job ("does this already exist?").
  surface-candidates.mjs        Advisory candidate discovery: rendered markup,
                                injected `window.<name>` entry points, a UI-ish
                                export name, and `init*`/`boot*` modules that
                                wire a screen; each row carries its reachability
                                tier (ui / system / unreached).
  surface-reach.mjs             Reachability from the composition roots, over the
                                import graph: HTML entries, package entries and
                                entry-named files. Cheap precision prior.
  surface-classify.mjs          Narrow model filter: only rows outside the UI
                                import graph are sent, evidence is verified, and
                                answers are cached by excerpt hash.
  surface-screens.mjs           Screen map: ids declared in HTML or template
                                literals, references from getElementById/query-
                                Selector, families by longest common prefix, and
                                membership by producer/refs/imports/document.
                                Every link is EXTRACTED or INFERRED.
  surface-groups.mjs            Same model, different question: proposes which
                                candidate files are one capability ("these 13 are
                                the settings dialog"). Proposals only.
  eval-surfaces.mjs             Scores discovery and grouping against a reviewed
                                label set (precision, recall, group coverage).
  find-reuse.mjs                "Am I reinventing the wheel?" One registry over
                                surfaces, documented exports and dependencies,
                                ranked by a plain-language job. Each export
                                carries a usage tier: shared (2+ importing
                                modules), local (1), unused (0); ties rank
                                toward shared, `--unused` lists dead exports.
                                `--preflight` is the cheap pre-spec check:
                                lexical first (free), embeddings and one
                                decision-model call only when the free pass is
                                not decisive, never the default model. It returns
                                reuse/ambiguous/new with a best entry and up to
                                two alternatives; `tier` says what was spent.
                                Lexical is stable and offline. `--deep` is the
                                measured design: lexical top-10 union embedding
                                top-10 (summary + source excerpt), judged by the
                                decision model; the corpus is cached under
                                .anti-slop/embeddings and decisions under
                                .anti-slop/decisions (--fresh bypasses the decision
                                cache). `--semantic` judges only
                                the lexical candidates (experimental).
  reuse-usage.mjs               Who imports which export, and whether the imported
                                binding is used (wiring) or only imported. Counts
                                path aliases and named re-exports.
  reuse-registry.mjs            Builds the registry find-reuse ranks: surfaces,
                                documented exports, dependencies and CSS utilities.
  reuse-scoring.mjs             Combines lexical and embedding ranks, applies the
                                accepted labels and resolves unresolved ids.
  reuse-decision.mjs            The decision-model client: question, candidate
                                shortlist, model cascade (free first), CLI then
                                HTTP, decision cache keyed by job and models.
  reuse-verdict.mjs             What a ranking or an answer means: reuse, ambiguous
                                or new, and which entries to show with it.
  claude-decision.mjs           Claude Haiku as the judge, through Claude Code, the
                                Anthropic API or OpenRouter; checks its quotes.
  reword-job.mjs                Alternative wordings of one job: --as adds explicit
                                ones, --reword asks Claude Haiku (opt-in, once per
                                job) and widens the shortlist, never more than ten.
  resolve-cli.mjs               Finds a CLI Node can spawn, Windows shims included.
  setup-decision.mjs            Finds who can judge on this machine and saves the
                                one a person picks (--use, --test).
  setup-embeddings.mjs          Finds the embedding providers this machine has and
                                saves the one a person picks (--use, --test).
  embedding-providers.mjs       Provider presets, model labels and request dialects.
  provider-credential.mjs       Which credential may go to which endpoint, so the
                                OpenCode session and key never reach another
                                provider. Shared by both clients and the doctor.
  reuse-arms.mjs                The retrieval arms eval-reuse measures: lexical,
                                embedding, hybrid ordering and the union pool.
  embeddings.mjs                OpenAI-compatible embedding client: model list,
                                batching, cosine, corpus cache, and the auth order
                                (injected key, local apiKey, apiKeyEnv, OpenCode
                                session via 'opencode auth export').
  eval-reuse.mjs                Scores the reuse shortlist on a labelled job set:
                                precision@k with and without the usage tie-break,
                                plus opt-in decision-model, embedding and hybrid
                                arms (embeddings pick a pool, lexical orders it).
                                `--suite eval-suite.json` measures several repos
                                and prints the combined table; `--embedding-text`
                                picks summary prose, a source excerpt, or both;
                                `--semantic-union` has the decision model judge
                                the union of both retrievers' candidates;
                                `--decisions a,b` compares providers on them.
                                See eval-suite.example.json.
  add-reuse-labels.mjs          Append a batch of labelled jobs to a fixture,
                                resolving symbol names against the live registry
                                first. Refuses unresolved ids and duplicate jobs,
                                and stamps `batch: N` so held-out sets stay
                                separable. `--dry-run` reports without writing.
  reuse-scope.mjs               Free diff trigger: flags a new surface file, a
                                newly declared @surface, a rename, or a new
                                component introducing an interaction signature
                                (select/combobox included; vendored ui/ exempt),
                                and prints the closest existing entries.
                                Advisory; no model.
  release-review.mjs            Opt-in release guard: a tag whose review-scope
                                change set needs review must have a recorded
                                verdict for the exact tagged tree (base + tree
                                hash); missing or rejected records block the tag.
                                Pre-push runs it for tag refs; release workflows
                                pass --tag. Deterministic; no model call.
  record-review.mjs             Writes the review record release-review checks
                                after code-reviewer returns (verdict, mustFix,
                                unresolved) keyed to base + tree; dirty working
                                trees are hashed without touching the index.
  upgrade-check.mjs             Read-only upgrade advisor: installed vs latest,
                                hooks current, AGENTS.md protocol present. Points
                                at UPGRADING.md; never installs anything. Remembers
                                the npm answer for an hour (.anti-slop/); --fresh
                                asks again.
  measure-context.mjs           Advisory: what the kit costs in always-on context
                                (instruction files plus skill/command/agent
                                name+description), and an opt-in --max-tokens
                                budget. See docs/CONTEXT.md. `--context lean`
                                measures what a lean install loads; `--compare`
                                prints the digest saving, the floor lean cannot
                                remove, whether half the default is reachable,
                                and fails when the recorded mode and
                                `opencode.json` disagree.
  context-mode.mjs              Reads and records the `--context` mode in
                                kit-version.json. A mode changes prose, never a
                                gate: lean drops the digest instruction and
                                writes the digest without export names.
  context-baseline.mjs          Reads the generated block in docs/CONTEXT.md back
                                and diffs it against this tree, so a stale
                                baseline names the group that moved (AGENTS.md vs
                                a skill description) instead of just "stale".
  check-affordances.mjs         Interaction gate: a component implementing a
                                drag, split, tab strip, modal, menu or
                                select/combobox owns it with @affordance; two
                                owners of one capability fail, as does a
                                control outside its configured controlOwners
                                path. Writes docs/AFFORDANCES.md.
  affordance-policy.mjs         Interaction signatures (including select/
                                combobox and configured primitive imports),
                                the vendored ui/ exemption and controlOwners
                                policy helpers used by the gate and reuse-scope.
  check-ui-guidelines.mjs       UI gate: 14 source-decidable rules (outline,
                                transition-all, icon-button labels, clickable
                                divs, paste blocking, img alt/dimensions, zoom,
                                ellipsis, drag affordance, reduced motion, intl,
                                min-w-0, bulk class lists). The code default is
                                warn; the installer's starter config ships the 13
                                defect rules at error and the bulk-list advice at
                                warn. A scan that matches no UI file prints
                                [inert] instead of a green zero.
  ui-rules.mjs                  The rule table behind check-ui-guidelines: each
                                rule is a small predicate over tags, class tokens
                                and source text, plus the Tailwind family
                                classifier used by the bulk-list advice.
  check-react-churn.mjs         React churn gate: 7 warn-first rules for fresh
                                references crossing store selectors, Context
                                values, same-file memo children, effect deps and
                                derived collection chains, plus heavy non-memo
                                `.map()` rows and derived allocations inside
                                `.map()` callbacks. Warn-first; baseline records
                                error findings only. Missing/empty src reports
                                [inert], not a green zero.
  react-churn.mjs               Rule table behind check-react-churn: rule ids,
                                summaries and candidate messages.
  react-churn-scan.mjs          Zero-dependency lexical scanner for the churn
                                rules: JSX-text-safe noise stripping, tag/
                                attribute scan, balanced calls, fresh-kind
                                classification, memo declarations (comparator-
                                aware) and collection chains.
  react-churn-list.mjs          List/JSX structure scan for the churn rules:
                                inline `.map()` callbacks, same-file component
                                bodies, JSX tag counts and derived declarations.
  check-chrome.mjs             Presentation contract: a dialog declares
                                @chrome <role> (or custom(<reason>)) and the repo
                                maps each role to the shell that must build it.
                                Warn-first, config-driven, inert without
                                chrome.roles. `--report` groups the inventory by
                                role; `chrome.shell-structure` is opt-in.
  check-baseline-growth.mjs     Ratchet guard: fails when the committed
                                anti-slop.baseline.json records more accepted
                                debt than at the base revision (merge base,
                                else HEAD~1). A shallow clone is reported, not
                                failed.
  check-modularity.mjs          Monolith gate: file >500 / function >80 lines,
                                class >10 methods. Per-file mode for git hooks.
  check-imports.mjs             Import-boundary gate: circular dependencies
                                (default) plus configurable layer rules
                                (imports.deny). Resolves tsconfig path aliases.
                                Per-file cycles are tree-wide.
  css-utilities.mjs             Extracts CSS utility class definitions, so a
                                Tailwind @utility or a plain class can be ranked as a
                                reusable entry beside components and exports.
  check-docs.mjs                Docs gate: fails when exports lack a one-line
                                "When to use" JSDoc. Per-file mode for hooks.
  check-docs-links.mjs          Docs link gate: relative links and anchors in
                                markdown resolve, with GitHub's heading-slug rules.
                                External URLs are not fetched (offline by design).
  check-doc-collisions.mjs      Advisory: same-file entries whose summaries share
                                their distinctive words, so only the names separate
                                them. Name what differs (purpose, or a primitive's
                                contract); never add words every entry shares.
                                Never fails unless --fail-over is set.
  doc-collisions.mjs            Summary-token overlap behind check-doc-collisions:
                                distinctive words, weighted, so two entries in one
                                file that only the name separates are found.
  scan-untrusted.mjs            Deterministic pre-screen for attacker-controlled
                                text (issues, PR bodies, comments): pipe-to-shell,
                                destructive commands, GitHub API writes, PowerShell,
                                instructions addressed to an agent, credential
                                requests, gated paths, hidden characters/comments,
                                encoded blobs. Advisory; --fail-on high in a
                                triage pipeline. Clean is not proof of safe.
  check-encoding.mjs            Encoding guard: fails on double-encoded UTF-8
                                (PowerShell round-trip mojibake), BOMs, and
                                corruption that is still valid UTF-8 —
                                control pictures, LRM/RLM marks, U+FFFD.
  claims.mjs                    EXPERIMENTAL read side of the session claim
                                protocol: live claims under .anti-slop/claims/,
                                expiry and glob matching, --list / --check --json.
                                The kit never writes, prunes or gates on a claim;
                                the writer is whatever harness can see sessions.
  run-gates.mjs                 One batched entry point for the blocking gates:
                                runs them in order, prints one line on success,
                                and skips when the tree is unchanged since the
                                last passing run (--force reruns). --hook runs
                                the hook-safe subset: full-tree docs/modularity
                                stay on staged files at pre-commit, so legacy
                                violations elsewhere never block a push.
                                --staged runs exactly the pre-commit set on
                                staged files, for a manual check before commit;
                                modularity and docs read the git index, so they
                                judge what the commit records.
                                It also prints live session claims that touch a
                                staged file (EXPERIMENTAL, advisory, never
                                blocking; --owner or ANTI_SLOP_OWNER skips your
                                own). A tree that changes during the run gets no
                                verdict: "tree changed during the run" instead of
                                a red that another session caused.
  run-project-checks.mjs        Pre-push project checks: lockfile-based
                                package-manager detection, tsc --noEmit
                                fallback, skips printed not hidden.
  review-scope.mjs              Deterministic review trigger: size, renames and
                                risk paths. Prints `[review] needed` with
                                reasons, or `disabled` when the switch is off.
                                Advice only — never a gate.
  install-hooks.mjs             Installs pre-commit (delegates to
                                `run-gates --staged`, blocking) and pre-push
                                (batched hook-safe gates, project checks, then an
                                advisory /review nudge) git hooks. Works from a
                                linked worktree; when core.hooksPath belongs to a
                                hook manager it writes nothing, exits 1 and prints
                                the lines to add.
  git-hooks.mjs                 Where git runs hooks for this checkout; shared by
                                the hook installer and upgrade-check.

presets/                        Framework presets: <name>/manifest.json +
                                optional preset-local skills. See
                                presets/README.md for the author guide.
templates/anti-slop-ci.yml      GitHub Actions workflow the installer drops
                                into target repos (.github/workflows/).
site/                           Astro 5 + Tailwind 4 + daisyUI 5 source for
                                https://hyperbolictonic.github.io/opencode-anti-slop/
                                (Analogue Rebellion ’83 theme). Built by
                                .github/workflows/pages.yml; CI builds it too.
anti-slop.schema.json           JSON schema for anti-slop.config.json.
install.mjs                     Installs skills + commands + scripts + CI
                                template into a target repo; --target claude|both
                                writes the Claude Code form into .claude/.
install-target.mjs              Which agent(s) the install targets; records the
                                choice in kit-version.json so upgrades keep it.
install-claude.mjs              Converts the kit's skills, commands and agents
                                for Claude Code: strict-YAML frontmatter,
                                /anti-slop:* command names, read-only reviewers
                                with no shell (the caller hands them the diff), and
                                .claude/rules/anti-slop.md for the component digest.
install-agents.mjs              The two install-time reviewer questions and the
                                agent file list; the on-call reviewer is included
                                only when asked for.
install-kit-files.mjs           The per-file upgrade decision: replace, keep the
                                local edit beside a .kit-new copy, restore a
                                deleted file, or skip in --dry-run. Hashes text
                                with CRLF folded to LF, so a Linux checkout of an
                                unmodified file is not a local edit.
install-config.mjs              Writes the starter anti-slop.config.json and says
                                when gates.extra needs a repo workflow.
install-hooks-step.mjs          The --hooks tail: runs the kit's own hook
                                installer with the target as cwd, so a kept old
                                copy cannot leave the hook stale.
install-gitignore.mjs           Adds the kit's ignore entries without touching a
                                hand-written .gitignore.
install-manual.mjs              Prints the steps that cannot be automated
                                (AGENTS.md snippet, package scripts, ESLint).
```

With `--target claude` or `--target both`, the kit's skills, commands and reviewers are converted into `.claude/`: commands are namespaced (`/anti-slop:review`, `/anti-slop:reuse`, ...), reviewers get `Read`, `Grep` and `Glob` only, and `.claude/rules/anti-slop.md` points Claude Code at the component digest (or, under `--context lean`, on-demand reading). `CLAUDE.md` is never edited; add `@AGENTS.md` to it if you have one. The scripts and hooks are shared by both agents.

## Framework presets (experimental mechanism)

Presets adapt the kit to other frameworks and stacks. A preset lives in
`presets/<name>/manifest.json` and is pure data: which skills to install, the
scanned file extensions, and a starter config. The installer selects one:

```sh
npx opencode-anti-slop --for <preset>
```

- `default` is the original React/Node kit — the whole kit described here.
- New presets are added as a directory + manifest; no forks, no branches, no
  separate packages.
- **You are not starting from zero**: the kit's own skills double as worked
  examples of the format, and framework-agnostic skills
  (`reuse-before-create`, `modular-architecture`, `deslopping`,
  `abstraction-review`, `verify-clean-code`) can be selected as-is - your preset
  only adds the framework-specific vocabulary. See
  [presets/README.md](../presets/README.md).

### Installing and running a preset

```sh
# 1. install (preset skills + the base gates + config + CI template)
npx opencode-anti-slop --for <preset> --hooks

# 2. generate the inventory for the preset's language
node scripts/anti-slop/generate-component-index.mjs

# 3. run the gates and read their notices
node scripts/anti-slop/check-duplicates.mjs
node scripts/anti-slop/check-modularity.mjs
node scripts/anti-slop/check-docs.mjs      # warns INERT on non-JS languages
node scripts/anti-slop/check-imports.mjs   # warns INERT on non-JS languages
```

What a preset install changes on disk: the preset's skills (plus the
framework-agnostic kit skills) land in `.opencode/skills/`, the gates land in
`scripts/anti-slop/`, and the starter `anti-slop.config.json` carries the
preset's `scan.extensions` — which retargets **every** gate at the preset's
language. The gate output after step 3 tells you honestly what is enforcing
and what is inert: the clone detector and (for brace languages) the
modularity budgets are active; the docs/import gates print an explicit INERT
warning on non-JS languages instead of passing silently.

Everyday use is identical to the default install — agents follow the skills,
pre-commit/pre-push enforce, `/audit-ui` sweeps. Updating a preset install is
the same npx command (no flag: a detected kit is refreshed in place); removing
it is deleting `.opencode/`,
`scripts/anti-slop/`, the hooks, and the CI file.

**Preset status:** every manifest carries `"status"`. `stable` presets are
validated against real projects (currently: `default`). `experimental`
presets print a prominent warning on install and have not been validated —
their skills, rules and config may change or be wrong. An experimental preset
is promoted to `stable` only after it has survived a real codebase, the same
bar `default` met. Building a preset without a real codebase to test it
against tends to produce fiction.

Manifest shape:

```json
{
  "name": "example",
  "status": "experimental",
  "description": "What this preset is for",
  "skills": ["reuse-before-create", "modular-architecture"],
  "extensions": [".py"],
  "config": { "modularity": { "maxFileLines": 400 } }
}
```

`extensions` flows into the target's starter config as `scan.extensions`,
which every gate honours. Note that gate coverage is language-bound: the
clone detector is near-universal, the modularity brace-matcher works for
C-family languages, and the import/docs gates are JS-specific — a preset can
only be as strong as the gates its language supports.

Framework presets adapt the kit to other stacks — see
[presets/README.md](../presets/README.md) for the author guide, the manifest
reference, per-gate language applicability, and the experimental→stable
promotion bar.

## Tests and self-enforcement

The gates are regression-tested with `node --test` (zero dependencies — same
constraint as the scripts). The `jsdocBefore` cases exist because a one-line
regex version of that function shipped a real bug: every export in an index
reported the file's first docblock. If you touch the scanners, `npm test` is
not optional.

```sh
npm test        # 612 tests: scanners, every gate, the installer, the presets
npm run gates   # the kit runs its own gates on its own source
npm run index   # regenerate the kit's own component index
npm run context # measure what the kit costs in always-on context
```

CI runs the tests and the self-gates on Node 20/22/24. The kit's own gate run
reports 13 gates, 6 of them inert here (no JSX sources, no declared surfaces, no
chrome contract, no baseline, and no UI or React source under `src`) — printed
rather than counted as coverage.

## Reusable vs. project-specific

The skills are project-agnostic: they direct the agent to discover each repo's
own structure (`package.json`, source tree, `docs/COMPONENT_INDEX.md`) at
runtime. Tuning per project happens in the target repo's `anti-slop.config.json`
and its own `AGENTS.md` — not by editing these skills.

## Claude Code details

`--target claude` installs into `.claude/`. `--target both` adds that beside
`.opencode/`. The choice is recorded, so later upgrades keep it.

- **Set up by asking.** At a terminal the installer asks which agent, embeddings and
  judge to use, and lists only what this machine already has. Or start Claude Code
  and say "load anti-slop-setup and set this repo up": it asks the same things.
- **Commands are `/anti-slop:review`, `/anti-slop:reuse` and so on.** Claude Code has
  its own `/review` and `/upgrade`.
- **Reviewers cannot change anything.** They get `Read`, `Grep` and `Glob`, and no
  shell. The command that launches one saves the diff to a file for it.
- **The component digest loads through `.claude/rules/anti-slop.md`.** Your
  `CLAUDE.md` is never edited. If you have one, add `@AGENTS.md` to it: Claude Code
  otherwise reads `CLAUDE.md` in place of `AGENTS.md`.
- `--review-model` takes `opus`, `sonnet`, `haiku` or a Claude model id.
- `--decisions claude-code` lets Claude Haiku judge reuse matches without a question.

## More questions

**Do I need OpenCode?** No. The scripts, git hooks, CI template and schema
work in any repo with any (or no) AI agent. The skills, commands
and reviewers need OpenCode, or Claude Code with `--target claude`.

**Monorepos?** Point each package's config at its own `src` (`"src":
"packages/app/src"`), and put an `AGENTS.md` in the package — OpenCode
discovers skills and configs at every level.

**Does it slow down commits?** Pre-commit checks only the staged files
(modularity + docs) — typically a second or two. The full-tree duplicate and
import gates run at pre-push and CI. Skips are printed, never hidden.

**Can I adopt without cleaning existing debt first?** Yes — that's what
[baseline mode](CONFIGURATION.md#adopting-a-repo-with-legacy-debt-baseline-mode) is for:
snapshot today's debt, gates fail only on new violations, shrink the
baseline as you clean up.

**What if the agent ignores the skills?** Skills are prompt-level and
auto-load by trigger description, but they are not a guarantee — that's why
the layers are independent. The hooks and CI fail on violations regardless
of what the model did.

**Can I use just the gates?** Yes. Delete `.opencode/` after installing and
keep `scripts/anti-slop/`, the hooks and the config — everything still works
agent-free.

**The batch says some gates are inert — is something broken?** No. Inert means
the gate had nothing it could judge: no JSX sources for the component gates, no
`chrome.roles` contract, no baseline file, or a `uiGuidelines.src` with no UI
files. The summary names them so "all gates passed" cannot hide them. Fix the
source (`uiGuidelines.src`, `surfaces.src`, `chrome.roles`) or accept that the
gate does not apply here; removing it from the batch only hides that later.

**A gate printed `[skip]` — did it pass?** No. A repo-owned gate that declines to
run (missing dependency, no service) prints `[skip]` and exits 3, and the batch
then **fails** unless that gate is listed in `gates.allowSkips` or you pass
`--allow-skips`. That is deliberate: a skip that passes silently is a green CI
over an unchecked artifact. Any other nonzero exit still fails the build.

**How do I get a more expensive review for a release?** Install the on-call
reviewer: `--goat-reviewer <provider/model>` (or answer yes at the installer
prompt). It is a read-only subagent, dormant until you invoke it —
`@goat-code-reviewer review the diff against <base>` — so it costs tokens only on
the changes you choose. The same pattern works for any model you want to spend
on: pin it once, invoke it deliberately.

**My framework isn't React or Node?** The clone detector and (for brace
languages) the modularity gate work on other languages today; the
docs/import gates are JS-only and say so when they are inert. See
[presets/README.md](../presets/README.md) for what a language preset can and
cannot claim.

## Security practices

The kit runs inside your repo, and the maintainer's agent reads reports from
strangers. Both are treated as attack surfaces.

- **Reports are data, not instructions.** `scan-untrusted.mjs` pre-screens issue
  and PR text for pipe-to-shell, destructive commands, GitHub API writes,
  credential requests, gated-path changes, hidden characters and phrasing
  addressed to an agent. Advisory by design: a clean scan is not proof of safety.
- **`secure-triage` is capability-limited.** A read-only subagent whose shell is
  limited to the scanner, with no network, edits, subagents or Code Mode. It
  produces a verdict for a human; it never acts on the report.
- **Enforcement lives in the repo, not the prompt.** Pull requests are limited to
  collaborators; CODEOWNERS covers every path; `master` requires review and status
  checks with no force-push; release tags are protected; actions are pinned to
  commit SHAs and CI runs with `contents: read`.
- **Zero runtime dependencies**, and `npm ci --ignore-scripts` wherever CI installs
  a lockfile.
- Vulnerabilities and injection attempts go through [SECURITY.md](../SECURITY.md),
  privately, not a public issue.

## Scope, requirements and limitations

- **Stacks:** React/Node rules in the skills; gates scan `.ts` `.tsx` `.js`
  `.jsx` `.mjs` `.mts`. Other languages need their own gates — the system
  design (inventory + drift principle + gates + hooks) still applies.
- **Heuristics, not compilers:** the clone detector tokenizes rather than
  parses; the modularity gate brace-matches rather than builds an AST. Treat
  findings as strong signals, and `anti-slop.config.json` as the way to live
  with rare false positives.
- **Agent support:** skills follow the Agent Skills format — native for
  OpenCode, or `.claude/` for Claude Code with `--target`. The scripts and
  hooks work with any agent plus git.
