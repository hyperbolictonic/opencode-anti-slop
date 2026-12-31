# Configuration

Every option in `anti-slop.config.json`, baseline mode for repos with existing debt,
and what the kit does and does not call duplication.
Start with the [overview](../.github/README.md).

- [Tuning per repo](#tuning-per-repo-anti-slopconfigjson)
- [Baseline mode](#adopting-a-repo-with-legacy-debt-baseline-mode)
- [What counts as duplication](#what-counts-as-duplication--and-what-doesnt)

## Tuning per repo: `anti-slop.config.json`

Each gate reads `anti-slop.config.json` from the repo root. A JSON schema ships
with the kit (`anti-slop.schema.json`) and every key is validated on load —
unknown keys and wrong types are warned about instead of silently disabling
your tuning. Editor autocomplete:

```json
{
  "$schema": "https://raw.githubusercontent.com/hyperbolictonic/opencode-anti-slop/master/anti-slop.schema.json",
  "duplicates": {
    "src": "src",
    "minTokens": 50,
    "threshold": 3,
    "ignore": ["src/collections/**"]
  },
  "modularity": {
    "src": "src",
    "maxFileLines": 500,
    "maxFunctionLines": 80,
    "maxClassMethods": 10,
    "ignorePaths": ["src/generated/**"]
  },
  "docs": {
    "src": "src",
    "ignorePaths": ["src/collections/**"],
    "ignoreExports": ["metadata", "dynamic"]
  },
  "imports": {
    "deny": [{ "from": "src/app/**", "forbid": "src/collections/**" }]
  },
  "surfaces": {
    "src": "src",
    "reportPath": "docs/SURFACES.md"
  }
}
```

- **`output`** - `"full"` (default) or `"summary"`, honoured by every
  list-printing gate. Summary prints counts plus the first occurrence per rule
  and a mandatory tail (`N more … hidden - run without --summary to see them`);
  `full` lists every finding. Hooks call the gates bare, so this is how a repo
  makes their output terse without changing exit codes (identical in both
  modes). `--summary` / `--no-summary` override it per invocation.
- **`duplicates`** - `minTokens`: clone window size in normalized tokens
  (lower = more sensitive). `threshold`: max duplicated-lines **percent across
  the scanned tree**; `0` disables failing (report only). It is a **ratio**:
  adding a large clean file lowers it without removing a clone, so
  `maxDuplicatedLines` (absolute ceiling, unset by default) and a committed
  baseline are the guards against dilution — the gate checks both before the
  percentage. `ignore`: globs
  relative to the scan root for **framework-idiomatic declarative files** — their
  repetition is shape, not logic. `includeTests` (default `false`): also scan
  `*.test.*`/`*.spec.*` files — copy-pasted test scaffolding is logic that
  drifts, but intentional fixture/table-test similarity adds noise, so it is
  opt-in. Exclusions are printed on every run.
- **`affordances`** — `src`: directory scanned for interaction
  implementations and `@affordance` tags. A component that implements a
  pointer drag, a resizable split, a tab strip, a modal, a menu or a
  select/combobox declares the capability it owns (`@affordance <capability> -
  <summary>`); two owners of one capability fail, and an implementation with no
  owner fails unless its path is in `allow` (globs, for vendored or generated
  code) or under a vendored `ui/` directory (the primitive layer, exempt like
  `@primitive` blocks for surfaces). Select/combobox signatures cover a raw
  `<select>`, `role="combobox"` / `role="listbox"`, `aria-haspopup="listbox"`
  and imports of `primitiveImports` (for example `["ui/select",
  "ui/combobox"]`; entries are path suffixes, so `@/components/ui/select`
  matches `ui/select`). `controlOwners` pins a capability to one canonical owner
  path (`{ "control.select": "src/components/Select.tsx" }`); any other file
  implementing that kind - raw control, wrapper or direct primitive import -
  fails and names the owner. `reportPath` is the ledger `--write` generates,
  default `docs/AFFORDANCES.md`; `--check` fails when that file is missing or
  no longer matches the tags (register it under `gates.extra` to gate drift),
  and `--write` refuses to blank a non-empty ledger from an empty scan unless
  `--force`. `--candidates` lists untagged implementations without failing.
- **`uiGuidelines`** - `src` (default `src`), `ignorePaths` and `rules`:
  per-rule severity for the 14 source-decidable UI checks (`warn` default,
  `error` opts in, `off` disables). The starter config written by the installer
  ships the thirteen defect-shaped rules at `error` and `ui.class-list-bulk` at
  `warn`, so a fresh install is armed rather than report-only; a repo with
  pre-existing findings is red until you set the inapplicable rules to `off`
  and baseline the rest. Covers outline-none without a focus ring,
  transition-all, icon-only buttons without a label, clickable divs, blocked
  paste, missing img alt or dimensions, disabled zoom, `...` literals, pointer
  drags without select-none/touch-none, animation without
  prefers-reduced-motion, `toLocale*` without a locale, and flex-1 truncation
  without min-w-0, and a class list past `bulkClassTokens` (default 14 static
  utility tokens) that should be extracted into small named utilities by
  concern. The scan covers `.tsx`, `.jsx`, `.ts`, `.html` and `.css`: a long
  chain on a tag (`className="..."`, a braced or template literal with `${...}`
  interpolations stripped, or `className={CONST}` resolved to a same-file
  constant) and any assigned or returned class-like string (so a `const
  *_CLASS = '...'` in a `.ts` helper is still caught; prose strings are not).
  The finding links the `layout-composition` skill, which has the Tailwind v4
  `@utility` / `@apply` and per-concern composition guidance.
  `ignorePaths` is a glob list, printed like the other gates'
  exemptions; when it is omitted and a shadcn `components.json` exists, the
  directory named by its `aliases.ui` is exempted by default (vendored
  primitives, fixes belong upstream) — set `"ignorePaths": []` to opt out.
  `--update-baseline` records current error counts so adoption needs no cleanup
  PR. Judgement rules and the MIT attribution (Vercel Web Interface Guidelines,
  pinned commit `434b7f9`) live in [docs/UI-REVIEW.md](UI-REVIEW.md).
- **`reactChurn`** - `src` (default `src`), `ignorePaths`, `heavyComponents`
  (extra component names treated as heavy by `react.unmemoized-heavy-list`,
  added to the built-in `Markdown`/`MarkdownRenderer`/`Mermaid`/`Chart`/
  `A2uiSurface`/`VirtualList`/`CodeEditor` names) and `rules`: per-rule
  severity for seven advisory React reference/list-churn checks (`warn`
  default, `error` opts in, `off` disables): `react.fresh-store-selector`
  (inline selector passed to `use*Store`/`useStore`/`useSelector` returns an
  object/array literal, `?? []`/`?? {}` fallback or allocating call; `useShallow`
  wrappers are skipped), `react.context-inline-value` (inline object/array/
  callback as Provider/`*Context` value), `react.memo-inline-prop` (inline
  object/array/callback/allocating prop on a `memo()` child declared in the
  **same file**; a custom second-argument comparator is skipped because it
  owns comparison, imported memo components are invisible), `react.unstable-
  effect-dep` (inline object/array/callback/allocating call in `useEffect`/
  `useLayoutEffect`/`useInsertionEffect` deps), `react.derived-collection-chain`
  (two or more allocating collection calls chained outside `useMemo`/
  `useCallback` in `.tsx`/`.jsx` files), `react.unmemoized-heavy-list` (an
  inline `.map()` callback renders a same-file non-memo component with 4+ JSX
  tags or a built-in/configured heavy component), and `react.derived-list-props`
  (a derived allocation such as `.filter`/`.map`/`Object.values`/`new Set`
  declared in or passed inline from an inline `.map()` callback to a row prop;
  a same-file memo row with a custom comparator absorbs it). The starter config
  and default preset ship all seven at `warn`, so a fresh install is
  report-only for this gate; promote only the rules the repo has cleaned up.
  Only `error` findings are baselined - running `--update-baseline` while every
  rule is `warn` writes an empty `reactChurn` section, so promote first, then
  snapshot. The scan is lexical (zero dependencies) and covers `.ts`, `.tsx`,
  `.js`, `.jsx`; `ignorePaths` is a glob list, printed like the other gates.
  This is a candidate report for lag/churn review, not proof of a slow render
  and not a replacement for ESLint's hook rules or React Profiler measurements.
  See [docs/UI-REVIEW.md](UI-REVIEW.md).
- **`chrome`** — the presentation contract for dialogs. `roles` maps a
  `@chrome <role>` declaration to the shell that must build it
  (`{ "confirm": { "shell": "components/ui/ConfirmDialog" } }`); `custom` can set
  `reasonRequired`. `require` (scan-relative globs) or the default auto-detection
  (files importing/rendering `primitive`, default `DialogContent`) chooses which
  files must declare; `ignore` exempts shells and wrapper-only pages. Rules are
  `warn` by default, `off` for `chrome.shell-structure`; promote them in
  `chrome.rules`. `--report` prints the inventory grouped by role. No `roles`, no
  contract, and the gate is inert. The vocabulary is the repo's; the kit only
  owns the mechanism.
- **`gates`** — `extra`: repo-owned gates that run inside the same batch as the
  kit gates. Each entry is `{ "name", "script", "args"?, "hook"? }`; `script` is
  repo-relative and runs with the same node binary, so no shell quoting. They
  appear in `--list` as `(repo)`, fail the batch like a built-in, and participate
  in the unchanged-tree skip. This is how a local check (a design contract, a
  generated-code guard) survives an upgrade: put it outside
  `scripts/anti-slop/`, which `kit-files.json` owns, and register it here.
  A gate that declines to run prints `[skip]` and exits 3; that skip **fails the
  batch** unless the gate is named in `gates.allowSkips` (or `--allow-skips` is
  passed for a one-off run).
- **`surfaces`** — `src`: directory scanned for `*Dialog`/`*View`/`*Pane`/
  `*Sheet` exports in `.tsx` and `.jsx`, plus **any export tagged `@surface` or
  `@primitive` in `.tsx`, `.jsx`, `.ts`, `.js`, `.mjs` or `.cjs`**. Declarations
  are found from a token scan, so `export default function`, `export async
  function`, `export class` and `export const` (arrow/typed) all count. Outside
  JSX only the explicit tag counts: a `.ts` helper named `...View` is not assumed
  to be a UI entry point. For those repos `--candidates` is the adoption aid: it
  lists probable entry points from rendered markup (`<section`/`<main`/`<dialog`
  in a string, `innerHTML`), from page-side entry points published inside a
  script (`window.__openX = function`), from `init*`/`boot*`/`mount*` exports in
  UI-reachable files, and — weakest — from a UI-ish export name. Each row also
  carries a reachability tier (`ui` / `system` / `unreached`) computed from the
  import graph, so chrome is separated from services. `--classify` adds a narrow
  model filter: only rows outside the UI graph are sent (a service that parses
  HTML is not a screen), the model's evidence quote is verified against the
  file, and answers are cached in `.anti-slop/` by excerpt hash. The chain is
  free models, the paid fallback, then the session model (`reuse.guruModels`
  overrides it; drop the paid entry to keep it free-only). The CLI has no
  sampling flag, so `temperature 0` is sent on the direct-endpoint path. No
  model, no key: the heuristic list prints unchanged with a note. It never gates.
  `--all` includes already-tagged surfaces and primitives (the default hides them
  and prints the count, so a re-run after tagging says what it is auditing); the
  cache records the model, whether it was a paid fallback, the source and the
  timestamp, and prints them on a hit — `--refresh` re-asks instead.
  `--same-job` groups the candidates: the screen map first (element ids, families,
  import ownership), then the decision model for modules with no DOM footprint,
  printing which rule produced each group (`dom`, `imports`, `document`,
  `model`). Fold a group into one `@surface` and mark the rest `@primitive`;
  giving every member the same capability would collide. Measured on the labels:
  3 of 3 groups exact (settings 14/14, collaboration 4/4, deck 8/8) in ~3s —
  the map proposes, the rules are printed, nothing is tagged automatically.
  Measured on a 437-file `.ts`/HTML repo (zero JSX): 100% of 31 labelled
  surfaces at 84% file precision without a model, 100%/100% with `--classify`
  (24s first run, 2.4s cached). `eval-surfaces.mjs` reproduces the score against
  a committed label set; the experiments and rejected alternatives are in
  [docs/SURFACE_DISCOVERY.md](SURFACE_DISCOVERY.md). `reportPath`: where `--write` puts the generated
  catalog (default `docs/SURFACES.md`). `--check` fails when that file is
  missing or no longer matches the tags (register it under `gates.extra` to gate
  drift); `--write` refuses to blank a non-empty catalog from an empty scan
  unless `--force`. Every surface declares `@surface
  <capability> - <summary>`, or `@primitive <reason>` for a shared building
  block. A capability owns exactly one surface; renaming to dodge the collision
  is the lazy fix — fold one into the other. On an existing repo, adopt with
  `--update-baseline`: untagged legacy surfaces are recorded once and the gate
  fails only on **new** ones, so enabling it does not require tagging everything
  first. Collisions are never baselined. Tag a surface as you touch it and
  re-run `--update-baseline` to shrink the snapshot.
- **`reuse`** — the finder, not a gate. Lexical ranking is stable; **`--semantic`
  is experimental** (opt-in per run, may change). `src` (default `src`) is where
  the registry looks; if your code is not under `src/`, set it — this repo uses
  `"src": "scripts/anti-slop"`. A wrong `src` is reported rather than answered:
  `package.json` dependencies are always indexed, so the warning keys off
  **source** entries (a dependency-only registry answers "new" for every job
  without having read your code). `find-reuse` warns on stderr
  (`scanned no source files under '<src>' ... Set reuse.src or --src`) and
  `--json` carries `registry: { entries, sources, src }`.
  `candidates` (default 12: top exports/dependencies beside every surface),
  `decisionModels` (tried in order, free first: `jev-1.13-free` → `jev-1.16`;
  falls through on unavailable, rate limit or transport), `guruModels` (the
  experimental `@reuse-guru` chat chain, default DeepSeek 4.1 Flash free → GLM 5.3
  Flash free → Haiku 5.5 → session default; a free model can be unavailable, and
  the chain falls through to the next, then the session model), `endpoint` and
  `apiKeyEnv` for the direct System One endpoint when the OpenCode CLI is not
  available, and `apiKey` only in `anti-slop.local.json` (gitignored) or an env
  var - never in the committed config. **No key is needed when the OpenCode CLI
  is signed in**: the CLI is tried first and uses the stored session, so
  `opencode-go/*` models work without `apiKeyEnv` — a missing key note means no
  signed-in session (run `opencode auth login`), not "you must buy a key". The
  local file overrides only `reuse`
  keys, so it cannot weaken a gate. A missing server/model/key falls back to the
  lexical answer with a printed note. Exports also carry a usage tier from the
  import graph - `shared` (2+ importing modules), `local` (1) or `unused` (0,
  listed by `--unused`) - and ranking breaks ties toward shared entries. On the
  10-job Hypagon set that moved precision@3 from 60% to 80% with recall@10
  unchanged (`eval-reuse.mjs`). `enabled` (default true) governs
  `reuse-scope`; `autonomy` is `ask` (propose `/reuse`, then wait) or `auto`
  (follow the batch cadence). Never runs in hooks or CI as a model call; the
  pre-commit hook only prints the free trigger. The semantic pass always includes
  every surface (up to 40) plus the top exports and dependencies, so a paraphrase
  with no lexical overlap can still match; choosing only the lexical top-N made
  Jev answer "none" for "rename a chat" because the rename surface never reached
  it.
- **`classLiterals`** — `minOccurrences` (default 4): how often a normalised
  `className` literal may repeat before the gate flags it; `allow`: globs for
  design-system modules that legitimately own a literal (printed like every
  other exemption). Ordering, whitespace and `${...}` interpolations are
  normalised away, so reordering classes cannot hide a copy. Raising
  `minOccurrences` or widening `allow` to pass is the lazy fix — extract the
  component instead.
- **`modularity`** — size budgets in lines, methods and **declared exports**
  (`maxExportsPerFile`, default 20; re-exports belong to barrels and are not
  counted). Each limit has a **soft band** at `softFactor` of the hard cap
  (default 0.8): findings there print one aggregated note and exit 0, so
  pressure is visible without a cliff. A file may declare a **justified
  exception** next to the code —
  `// anti-slop: file-lines 620 — generated parse table` — honoured up to that
  number, printed on every run, and capped at `maxExceptions` (default 3) per
  repo; more than that fails as "a pattern, not an exception". Exceptions are
  per limit, so a `file-lines` exception never excuses a god class's method
  count. `ignorePaths`: globs (scan-root- or repo-relative) for files exempt
  from the budgets; the gate prints a notice naming every glob it exempts,
  because an exemption is a file the budget can no longer see. There are
  deliberately **no per-file budget overrides**: a source file over budget
  needs decomposition, not an exemption (see the `modular-architecture` skill),
  and a `fileLineOverrides` key is rejected with an explicit warning rather
  than honoured.
- **`docs`** — `ignorePaths`: files exempt from the docs gate **and excluded
  from the component index**, so the generator and the gate always agree.
  `ignoreExports`: export names that are framework configuration; the Next.js
  segment-config set is auto-defaulted when `next.config.*` exists.
- **`encoding`** — `ignorePaths`: globs exempt from the mojibake/BOM gate.
  Build output (`dist`, `dist-electron`, `build`, `out`, `.output`,
  `.svelte-kit`, `.nuxt`, `release`, `_site`, ...) is skipped automatically;
  use this for repo-specific generated directories. Exemptions are printed on
  every run.
- **`imports.deny`** — dependency-direction rules: a file matching `from`
  importing a file matching `forbid` is a violation. With no rules, the import
  gate still detects circular dependencies and says so. Deny violations are
  never baselined.
- **`imports.aliases`** — a `paths`-style map (`{ "@/*": ["src/*"] }`) relative
  to the repo root, for projects that keep path aliases somewhere other than
  `tsconfig*.json`. Aliases are read from the root `tsconfig*.json` first and
  used by both the import gate and the reuse usage tiers, so an `@/` import
  counts exactly like its relative form. Only the single-`*` pattern is
  supported.
- **`review`** — the optional independent reviewer, not a gate:
  `enabled` (default true) is the global switch — `false` means "this repo
  already has a review system", and `review-scope.mjs` then prints
  `[review] disabled` and proposes nothing. The installer sets it from the
  answer to its prompt (or `--no-reviewer`). `maxFiles` (5) and `maxLines`
  (200) are the size thresholds, `riskPaths` are globs that warrant review at
  any size (access, payments, migrations, CI), and `autonomy` is `ask` (default:
  propose once, then wait) or `auto` (follow the cadence agreed for the batch —
  see `/deslop` autopilot). Review never blocks; the gates are the only things
  that fail a build.
- **`release`** — opt-in release guard, **disabled by default**:
  `enabled: true` makes tag pushes matching `tagPattern` (default `v*`) run
  `release-review.mjs` in the pre-push hook (matching the remote `refs/tags/*`
  and checking the pushed oid, so `HEAD:refs/tags/v1` and alias refspecs are
  caught; deletions skipped), and any release workflow that calls it with
  `--tag`. It computes the change set with `review-scope` logic
  from `baseRef` (default `origin/master`, via its merge-base with the tagged
  commit; if that merge-base equals the tag, it falls back to the tag's parent
  so a tag on master is still scoped — point `baseRef` at the previous release
  tag for a full release range); if review is not needed the tag passes. If it
  is needed, the gate
  requires a JSON record under `recordDir` (default `.anti-slop/reviews`,
  untracked and gitignored; a custom `recordDir` must be gitignored too) whose
  `base` and `tree` match the exact tagged tree, with
  `verdict === requireVerdict` (default `accept`) and `mustFix === 0` and
  `unresolved === 0`. Write it after `code-reviewer` returns with
  `node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0
  --unresolved 0`; a fix after review changes the tree hash and invalidates the
  record, so the new tree needs a fresh accept. `review.enabled: false` skips
  the release guard too (the repo has its own review protocol).
- CLI flags override the config; the config overrides defaults. Hooks call the
  scripts bare, so the config governs them automatically.

## Adopting a repo with legacy debt: baseline mode

Whole-tree gates fail on pre-existing debt, and a red CI on day one trains
people to ignore it. The solution is a **ratchet baseline**: snapshot today's
debt once, and gates fail only on violations **newer** than the snapshot.

```sh
# one-time, per gate — writes/merges anti-slop.baseline.json
node scripts/anti-slop/check-modularity.mjs --update-baseline
node scripts/anti-slop/check-duplicates.mjs --update-baseline
node scripts/anti-slop/check-docs.mjs --update-baseline
node scripts/anti-slop/check-surfaces.mjs --update-baseline
node scripts/anti-slop/check-ui-guidelines.mjs --update-baseline

# review the movement before writing; prints the delta and writes nothing
node scripts/anti-slop/check-duplicates.mjs --update-baseline --dry-run
```

Write the repo baseline directly — it merges per section, so adopting a second
gate does not drop the first one's section. `--dry-run` is the review step: it
prints old → new totals, how many files would improve or grow, and exits nonzero
exactly when the real run would refuse (growth without `--force`). Never stage a
snapshot at a temp path and copy it over the baseline: `--update-baseline`
refuses a non-default target unless `--force`, because a standalone file holds
one section and copying it drops the others.

`check-surfaces` baselines only **missing declarations**: an existing dialog may
stay untagged until you choose its capability, but a new untagged surface fails,
and two surfaces claiming one capability always fail. That is what makes the
gate safe to enable on a repo whose dialogs predate it.

Commit the baseline file. From then on the gates pass while the tree is no
worse than the snapshot, and fail the moment anyone adds new debt. After
cleanups, re-run `--update-baseline` to shrink the baseline — the goal is for
it to reach empty. The baseline records accepted debt; do **not** update it to
absorb new debt.

`check-imports` baselines cycles the same way; `imports.deny` layer-rule
violations are never baselined (rules are declared deliberately, so violating
one is always new).

## What counts as duplication — and what doesn't

- **Counts:** logic whose copies can drift — repeated guards, repeated
  fetch/map flows, hand-rolled helpers for what a library or the framework
  already provides.
- **Doesn't count:** declarative scaffolding a framework requires you to write.
  The dividing line is *drift*: extract a repeated block only when its copies
  could behave differently. If a declarative block embeds a real rule (e.g.
  who may read a record), extract that rule to one place and reference it —
  the config stays, the behavior is single-source.
- **Prefer the framework's own primitives** (auth, field-level access,
  validation, versions) over hand-rolled equivalents — a second source of
  truth is worse than repetition.
