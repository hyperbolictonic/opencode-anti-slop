# Upgrading the kit

The kit is vendored into a repo (scripts, skills, commands, agents). Upgrading is
two parts: **install** the new files, then **apply the changes an installer
cannot make**.

`/upgrade` runs this checklist. This file is the same checklist for humans and
for agents that do not have the command.

## Quick path

```sh
node scripts/anti-slop/upgrade-check.mjs
npx opencode-anti-slop@<version> --for default --hooks
node scripts/anti-slop/check-surfaces.mjs
npm run gates
```

Pin the version (`@0.4.8`), or use `@latest` deliberately. `--hooks` installs the
current pre-commit/pre-push gates.

## What updates itself

Re-running the installer overwrites kit-owned files, as long as the target already
carries `scripts/anti-slop/kit-version.json` (the marker a completed install
writes):

- `scripts/anti-slop/*` (including `find-reuse`, `reuse-scope`, the split modules
  and `kit-version.json`, which records what was installed);
- `.opencode/skills/*`, `.opencode/commands/*`, `.opencode/agents/*` (the old
  `deslop-reviewer` is retired);
- the CI workflow template, when it is installed;
- `.gitignore` gains `anti-slop.local.json` and `.anti-slop/` when they are
  missing. Existing entries and custom lines are preserved, and a second run adds
  nothing.

It does **not** rewrite `anti-slop.config.json`, `AGENTS.md`, or `.git/hooks`.
Without the marker (a repo whose `.opencode/` came from somewhere else) existing
files are still skipped; pass `--force` for that first install.

## What you must do by hand

### 1. AGENTS.md — the before-you-build protocol

The installer only prints this block. Add it to the target repo's `AGENTS.md`:

```markdown
## Before creating anything
State the job in user terms — not the component name — and run:
`node scripts/anti-slop/find-reuse.mjs "<job>"`
- reuse / ambiguous → read the candidate; extend it or say why it is not the same job.
- new → name the capability and why nothing covers it.
- New dialog/view/pane/sheet also needs `@surface <capability> - <summary>`.
After the gates: `node scripts/anti-slop/reuse-scope.mjs --base <base>`.
```

Without it the gates still work; the habit does not.

### 2. Surface gate on an existing repo

The surface gate is in the hooks and CI template. The first run on a legacy repo
fails on untagged dialogs/views. Snapshot once, with approval:

```sh
node scripts/anti-slop/check-surfaces.mjs --update-baseline
```

Then tag surfaces as you touch them. Collisions are never baselined — two entry
points for one job must be folded together.

A repo whose UI is `.ts`/JS/HTML rather than JSX has no `*Dialog` export to
detect, so baselining finds nothing and the gate stays inert. Use the advisory
candidate pass first:

```sh
node scripts/anti-slop/check-surfaces.mjs --candidates
```

It lists probable entry points from rendered markup (`<section`/`<main`/
`<dialog` in a string, `innerHTML`), page-side entry points published inside a
script (`window.__openX = function`), and `init*`/`boot*` exports that wire a
screen, with a UI-ish export name as the weakest signal. Every row carries a
reachability tier, so chrome is separated from services. Add `--classify` to
filter the rows outside the UI import graph with a model: answers are cached in
`.anti-slop/` (gitignore it) and the heuristic list stands unchanged when no
model is available. Read the list, tag the real entry points with
`@surface <capability> - <summary>`, and `@primitive` the shared blocks. Then
run the gate (baseline only for what remains untagged).

### 3. Hooks

If `upgrade-check` reports them missing or outdated:

```sh
node scripts/anti-slop/install-hooks.mjs
```

The pre-commit hook runs the blocking gates plus the free reuse trigger; the
pre-push hook runs the full tree and then prints an advisory `/review` nudge when
`review-scope` flags the diff (large, moved files, or a risk path). The nudge
never blocks and is silent otherwise. Neither hook calls a model; only `/review`
does.

### 4. Config and keys

Defaults work. Add a `reuse` section only when tuning:

```jsonc
"reuse": {
  "src": "src",
  "enabled": true,
  "autonomy": "ask",
  "decisionModels": ["jev-1.13-free", "jev-1.16"],
  "guruModels": ["opencode/deepseek-v4.1-flash-free", "opencode-go/claude-haiku-5-5"]
}
```

Keys belong in `anti-slop.local.json` (gitignored) or an env var, never in the
committed config:

```jsonc
{ "reuse": { "apiKey": "..." } }
```

`decisionModels` falls through on unavailable/rate-limited/transport failures;
`guruModels` does the same and finally inherits the session model. Free models
being unavailable is normal, not an error.

### 5. Reuse output changed in 0.5

`find-reuse --list` prints a fourth column: the usage tier.

```
export  export:src/lib/date.ts#formatDate  Format a date.  shared
```

- `shared` = two or more importing modules, `local` = one, `unused` = none.
- If a script or agent parses that output, split on tabs and ignore the fourth
  field, or use `--json`.
- `find-reuse --unused` lists documented exports nothing imports — index
  hygiene, advisory. Nothing fails a build.
- Ranking now breaks coverage ties toward shared entries; the previous ranking
  is otherwise unchanged.

### 6. Adopting aliases, the affordance gate and UI guidelines

- **Aliases** are read from the root `tsconfig*.json` automatically (single-`*`
  patterns). If aliases live somewhere else, add
  `"imports": { "aliases": { "@/*": ["src/*"] } }` to `anti-slop.config.json`.
  The import gate and the reuse usage tiers share the map, so cycles and
  `shared` counts now include aliased imports.
- **Barrel re-exports** count as importers of the original export. As a result
  `find-reuse --unused` becomes accurate for alias/barrel codebases and its
  count drops (59 -> 15 on the reporting project). That is the fix, not a
  regression.
- **Affordances** is a new gate: a component implementing a drag, split, tab
  strip, modal or menu declares `@affordance <capability> - <summary>`, and two
  owners of one capability fail. Adopt with
  `check-affordances.mjs --candidates` (advisory list), tag the real owners or
  add genuine exceptions to `affordances.allow`, then run the gate.
  `--write` generates `docs/AFFORDANCES.md`.
- **UI guidelines** is a new gate that warns by default, so it does not fail an
  existing repo on day one. Its 13 rules cover outline-none without a focus
  ring, transition-all, icon-only buttons without a label, clickable divs,
  blocked paste, img alt/dimensions, disabled zoom, `...` literals, pointer
  drags without select-none/touch-none, animation without reduced-motion,
  `toLocale*` without a locale, and flex-1 truncation without min-w-0. Adopt
  with `--update-baseline`, then opt a rule into failing:
  `"uiGuidelines": { "rules": { "ui.outline-none": "error" } }`. Judgement rules
  and the MIT attribution are in [docs/UI-REVIEW.md](docs/UI-REVIEW.md).

### 7. Config with a byte-order mark, and the split surface modules

- A config file saved with a **UTF-8 BOM** is now read normally. Before, the BOM
  made the JSON invalid, so `loadConfig` fell back to defaults and every
  `"error"` rule quietly stopped enforcing. PowerShell 5.1
  `Set-Content -Encoding utf8` and several editors write that BOM, which is why
  it is worth re-running your gates after upgrading - they may now enforce what
  you thought you had already opted into.
- `check-surfaces.mjs` was split: `surface-extract.mjs` holds the parsing
  (`extractSurfaces`, `collectSurfaces`) and `surface-rank.mjs` the ranking
  (`jobTokens`, `rankSurfaces`). The gate file still re-exports all four names,
  so an import from `check-surfaces.mjs` keeps working; pointing at the new
  module is only necessary if you want the scan without the CLI.

### 8. The upgrade command now actually upgrades

`upgrade-check` tells you to re-run `npx opencode-anti-slop@latest`. Through
0.6.1 that command skipped every existing file, so it stamped `kit-version.json`
with the new version while `scripts/anti-slop` stayed old - a repo "upgraded"
from 0.5.0 was marked 0.6.1 with no `check-affordances.mjs` at all.

The installer now detects the marker and replaces kit-owned files (scripts,
skills, commands, agents, the CI template), writing the marker **last**.
`AGENTS.md`, `opencode.json` and `anti-slop.config.json` are still left alone.
If your repo is marked 0.6.1 but `scripts/anti-slop/check-affordances.mjs` is
missing, that is this bug - one re-run of the same command repairs it.

### 9. Vendored UI components are exempted, and say so

`uiGuidelines` now takes `ignorePaths` (globs), printed like every other gate's
exemption:

```
Ignoring 31 file(s) matching uiGuidelines.ignorePaths (**/components/ui/**).
```

When `ignorePaths` is **omitted** and a shadcn `components.json` exists, the
directory named by its `aliases.ui` is exempted automatically, with a note:

```
[note] components.json found: ignoring **/components/ui/** by default (vendored shadcn
       primitives - fixes belong upstream). Set uiGuidelines.ignorePaths to change it, or [] to disable.
```

- Vendored component libraries are the common first-day case: a missing focus
  ring in `components/ui/dialog.tsx` is fixed upstream, and silencing the rule
  instead would also hide the same defect in your own code.
- The exemption follows the marker's own alias, so a project that keeps its
  primitives elsewhere is handled without a hard-coded folder name.
- `"ignorePaths": []` turns the default off. Other vendor roots (`vendor/**`,
  `third_party/**`) are one config line away rather than guessed from a name: a
  first-party folder called `vendor/` would otherwise be exempted silently.
- `--report-only` still reports, so nothing starts failing on upgrade.

### 10. Terser gate output, chosen once

`check-duplicates` already had `--summary`. The kit now also accepts a top-level
config key, because hooks call the gates bare:

```jsonc
"output": "summary"   // default "full"
```

Summary prints counts plus the first occurrence of each rule and always states
how many rows are hidden:

```
duplicates: Found 18 clone region(s). Showing up to 3: …
ui: {rule}  9 findings  first src/x.tsx:1
0 error, 15 warn in 118 file(s). 11 row(s) hidden; run without --summary for the full list.
```

- Exit codes are **identical** in both modes: a summary hides rows, never a decision.
- `--summary` / `--no-summary` override the config per invocation.
- `check-duplicates` and `check-ui-guidelines` honour it today; the other gates
  print too few lines for it to matter and are tracked in #46.
- On the kit, `npm run gates` goes from ~1171 to ~618 tokens with this set.

### 11. A BOM'd baseline, and hooks that refresh

Two kit-owned artifacts that failed silently:

- **Baseline with a UTF-8 BOM** (PowerShell `Set-Content -Encoding utf8`, several
  editors) now loads and saves correctly. Before, the BOM made the file unparsable,
  which meant two things at once: the ratchet quietly ran with **no baseline** (so
  accepted debt looked new), and the next `--update-baseline` replaced every *other*
  gate's section, because the merge read `{}` as the existing state. If your baseline
  starts with a BOM, commit it again after upgrading or accept the re-baseline.
- **Git hooks now refresh.** A hook carrying the kit signature
  (`installed by scripts/anti-slop/install-hooks.mjs`) is replaced on a re-run or
  upgrade, with `[refresh]` printed. A hook you wrote yourself is still skipped
  unless you pass `--force`. Before, every existing hook was skipped, so an upgraded
  repo kept hook bodies missing any gate added since it was installed.

To pick up both: re-run `node scripts/anti-slop/install-hooks.mjs` (or the installer
with `--hooks`). Nothing has to be deleted.

### 12. Long class lists, and CSS utilities in the reuse registry

`ui.class-list-bulk` warns when a literal `className` has 14 or more utility
tokens. The message counts the families (layout, spacing, surface, type,
interaction) so the fix is several small utilities by concern - not one monolith
that moves the list into CSS and still cannot compose.

- Tailwind 4: `@utility pane-fill { ... }`, then `className="pane-fill surface-card"`.
- Tailwind 3: `@layer components { .pane-fill { @apply ... } }`.
- No Tailwind: one class per concern in a CSS module, or a component variant.

The gate prints the target for the detected stack once per run. Tune the threshold
with `"uiGuidelines": { "bulkClassTokens": 18 }`; disable it like any other rule
(`"ui.class-list-bulk": "off"`).

`cn()`/`cva()` composition is not counted: those strings are alternatives, not one
simultaneous list, so a variant-heavy component does not trip the rule.

Project-defined `@utility`, `@layer components|utilities` and CSS-module classes are
now indexed by `find-reuse` (as `class:` entries), with the comment directly above
them as the description. A new dialog that duplicates a class chain should find the
existing utility instead.

### 13. Deep reuse mode, and a doc-collision advisory

`find-reuse --deep` adds an opt-in retrieval mode: lexical top-10 union
embedding(prose + source excerpt) top-10, judged by the decision model. On 48
independently phrased jobs across two repos it measured 71% precision@3, against
25% for lexical, 44% for the decision model over lexical candidates, and 54% for
embeddings alone. The default is unchanged: lexical, free and offline.

- Cost: one embedding pass over the registry (a fraction of a cent at
  `qwen3-embedding-8b`, $0.01/1M) plus one decision call per query. The judge is
  the free decision model unless the cascade says otherwise.
- The corpus is cached at `.anti-slop/embeddings/<content-hash>.json`, keyed by
  every entry's text + model, so edits to documentation re-embed and reordering
  does nothing. `.anti-slop/` is gitignored by the installer.
- It degrades instead of failing: no embedding credential falls back to
  `--semantic` (lexical candidates); no decision model falls back to lexical +
  usage ordering inside the union.

Configure the provider under `reuse.embedding` (`model`, `endpoint`,
`apiKeyEnv`, `batch`, `useSession`). With OpenCode signed in, **no key at all is
needed**: the stored session is read via `opencode auth export` (never printed)
and used against the default OpenCode Go endpoint. A key is only for CI, another
machine, a different endpoint, or `useSession: false`. Any OpenAI-compatible
embeddings endpoint works.

> **If you set a custom `endpoint`:** up to 0.7.21 a missing key fell back to
> `OPENCODE_API_KEY` or your OpenCode session, and sent it to that endpoint. The
> fallback now applies to `https://opencode.ai` only, for `reuse.endpoint` as well.
> If you ran `--semantic`, `--deep` or `--embeddings` against another provider
> without naming a key for it, rotate your OpenCode key and sign in again. A
> custom endpoint that relied on the fallback now needs `apiKeyEnv` or `apiKey`. A
> server on `localhost` needs none.

To use another provider, run `node scripts/anti-slop/setup-embeddings.mjs`: it lists
what this machine has (OpenCode Go, OpenRouter, Voyage, Ollama, LM Studio), and
`--use <provider>` saves your pick in `anti-slop.local.json`. Existing configs keep
working unchanged, and their cached index stays valid.

`npm run docs:collisions` lists same-file surfaces/exports whose summaries share
their distinctive words, so only the names separate them. It is advisory (exit
0) unless `--fail-over N` is set. The fix is to state the behaviour in the words
the asker would use - "so two handles never clash", not "the taken set" - because
a summary that omits a behaviour cannot be retrieved, and one that states it in
implementation vocabulary usually is not either.

### 14. Security posture, and triage for outside reports

0.6.7 hardens the maintainer side rather than the gates.

- `scan-untrusted.mjs` pre-screens attacker-controlled text (issue and PR
  bodies, comments, pasted logs) for pipe-to-shell, destructive commands, GitHub
  API writes, credential requests, gated-path changes, hidden characters and
  comments, and phrasing addressed to an agent. It is advisory; `--fail-on high`
  turns it into a pipeline check. A clean scan is not proof of safety.
- `secure-triage` is a read-only subagent: shell limited to the scanner, no
  network, edits, subagents or Code Mode. It produces a report for a human and
  never acts on the content. The matching skill defines capture-as-data, the
  output contract, and the PR rule: review the diff as text, never run
  contributor code.
- Repo policy is explicit: pull requests are limited to collaborators,
  CODEOWNERS covers every path, `master` requires review and status checks,
  release tags are protected, actions are pinned to commit SHAs, and CI runs with
  `contents: read`. `SECURITY.md` lists prompt injection and supply chain as
  in-scope vulnerabilities.

What to do: re-run the installer or upgrade command to receive the scanner, skill
and agent. If you maintain a fork or a downstream kit, apply the same rulesets
(collaborator-only PRs, required review, SHA pinning) and keep
`npm ci --ignore-scripts` in CI. No config changes, and nothing new runs unless
you invoke it.

### 15. One gate command, a no-op rerun, and a review nudge

Gate runs were the dominant cost: each one is a full-context turn, most ran alone,
and more than half saw an unchanged tree since the previous check. Three changes:

- `npm run gates` (or `node scripts/anti-slop/run-gates.mjs`) runs every blocking
  gate in one command and prints one line on success. It records the tree
  fingerprint with the gates that passed, so a second run on an unchanged tree
  prints one line and exits. `--force` reruns; `--verbose` prints each gate.
- `verify-clean-code` now triggers **once per change set, immediately before
  committing**, not at the end of every task increment. That trigger, not the
  output volume, is what produced most of the runs.
- The pre-push hook calls the same runner with `--hook`: the hook-safe subset.
  Full-tree docs and modularity stay on staged files at pre-commit, so legacy
  violations elsewhere never block a push. A hook pass is recorded separately
  from a full pass, so it can never let a full run skip the gates it did not run.

Also in this release: `check-docs-links` accepts explicit `<a id>`/`<a name>`
anchors and generated `.html` links to checked-in `.md` files (73 false positives
on a real repo), and `test-manifest` skips instead of throwing when an adopter has
no `scripts.test`.

What to do: re-run the installer to receive the scripts, then
`node scripts/anti-slop/install-hooks.mjs` to refresh the hooks. Nothing else;
the config keys are unchanged.

### 16. Upgrades keep local edits, and an opt-in lean context mode

Two long-standing problems, both fixed without changing what any gate enforces.

**Local edits survive.** Upgrading used to replace every kit-owned path wholesale,
so a repo that adjusted `verify-clean-code` (the two-line edit that moves
verification to commit time) lost it on the next `@latest` — while deleting the
marker to protect it stopped every new gate from arriving. The installer now
records a sha256 per file in `scripts/anti-slop/kit-files.json` and compares:

| Disk vs recorded | What happens |
|---|---|
| unedited | replaced with the new version |
| edited | kept; new version written as `<file>.kit-new` |
| missing | restored (a deleted file is not an edit) |
| the kit has not changed it since | kept, no `.kit-new`, no nagging |

`--keep-local` keeps edits without the `.kit-new` copies, `--force` restores the
old clobber-everything behaviour, `--dry-run` prints the plan and writes nothing.
A pinned `--review-model` no longer looks like a local edit on the next upgrade.

**First upgrade from 0.6.x**: there are no recorded hashes yet, so that one
upgrade still replaces kit-owned files as before — but it copies the previous
content to `.anti-slop/pre-upgrade/` first and says so. From then on edits are
preserved. Commit local edits before upgrading and the backup is one
`git restore` away.

**`--context lean`** halves the always-on prose without touching enforcement:
the component digest is no longer registered as an instruction (read it when a
job is genuinely new), the digest is written without export names, and the skill
and command descriptions were tightened while keeping their trigger terms. The
mode is recorded in `kit-version.json`, so a plain reinstall keeps it and
`--context standard` restores the verbose set.

Measured on an installed repo (45 modules, no AGENTS.md): standard 1,633 tokens,
lean 697 — 43%. `node scripts/anti-slop/measure-context.mjs --compare` prints both
and fails when lean is over half.

What to do: re-run the installer (no new flags needed), then
`node scripts/anti-slop/install-hooks.mjs`. Add `--context lean` only if you want
the smaller always-on set.

### 17. Embeddings are a configured, cached provider chain

The semantic half of `find-reuse` was a per-query model call with no config
surface. It is now the same shape as the decision chain:

- **`reuse.embedding`** in `anti-slop.config.json` — `enabled` (false), `models`
  (tried in order, falling through on any failure), `endpoint` (any
  OpenAI-compatible `/embeddings`, a local one included), `apiKeyEnv`/`apiKey`,
  `dim`, `batch`. The singular `model` still works.
- **Cache key** is the ordered model list plus the endpoint plus every entry's
  text, so a model change invalidates the corpus rather than silently mixing
  vectors from two models.
- **The store is one file**: `cachedCorpus` reads and writes through an injectable
  JSONL store. Cosine over the corpus is sub-millisecond at this size; a database
  is a later swap behind that seam, not a rewrite.
- **Never fatal**: disabled, no credential, HTTP error or every model failing is
  one `[warn]` line and the lexical answer. `enabled: false` makes no call.
- **`eval-reuse` gains a third row** — lexical / semantic per query /
  semantic indexed — on the same labels, with the second run printing `[cached]`.

`--deep` now requires `reuse.embedding.enabled: true`; with the default config it
falls back to lexical and says so. `--semantic` is unchanged unless you enable
embeddings, in which case it uses the cached index as its shortlist.

What to do: nothing unless you want `--deep`; then add the `reuse.embedding` block
above and run `node scripts/anti-slop/find-reuse.mjs --deep "<job>"` once.

### 18. The cost policy reaches adopters, and `/delegate` ships with it

The kit's own `AGENTS.md` has carried a "where work runs" rule since 0.6.9, but
the installer's AGENTS.md paste block did not — so an adopter never saw it. The
block now includes it: the caching-aware break-even for delegating, the "a brief
that needs this conversation is not mechanical" test, the cap-the-report rule, and
one `run-gates` per change set instead of ten.

### 19. Cost figures come from the usage export

This section has now been wrong twice, both times by deriving a rate instead of
measuring one: first by ignoring caching, then by pricing the cache from the list
cached-read price as if the whole prefix hit it. A real 30-day export settled it.

**The method.** `GET /console/api/v2/usage/export?range=30d` returns one row per
model with `cost_usd` and the cached/input/output token counts. Sum `cost_usd`,
divide by tokens. Nothing else: the discount, the model mix and the actual cache
coverage all move the effective rate, and a list price is only a floor.

**What it measured**, 30 days, `deepseek-v4.1-flash`: 30,906 requests, 11.4B
cached, 155.7M input, 20.4M output, **$87.26** — `$0.0075` per 1M of context,
about **$0.003 per 332k turn**, an effective **0.06× the $0.12/M input price**.
The earlier estimate was `$0.0134` a turn, four times too high. The whole 30 days
was `$181.53`, not the `$700+` the bad rate implied.

That changes the delegation break-even, in the direction of delegating *less*:

```
N* = 1 + (C_sub · w) / ((C_main − C_sub) · r_eff)
```

With `r_eff ≈ 0.06`, `C_sub ≈ 20k`, `w ≈ 1.2`: **~2.2 turns at 330k, ~3 at 200k,
~6 at 100k**. A fresh subagent's 20k cold start is all uncached input (~`$0.0024`)
— roughly a whole warm 330k turn on its own — so a one-turn delegation loses
outright. A deeper cache discount makes delegation look worse, not better; do not
reuse an old break-even after a price change.

**Model choice is the cached-read price.** The same 30 days billed
`glm-5.3-flash` at `$0.034` per 1M of context — **4.5× the DeepSeek session** —
because cached read was `$0.03/M` against `$0.0024/M`, while input and output were
close. That one model line was 45% of the bill; moving it took the monthly
run-rate from ~`$181` to ~`$117`. Compare cached read first, not input price.

**Peak-hour pricing: tested, not supported.** Fitting daily cost against the share
of tokens in 276 candidate hour windows over 25 days gave a correlation with
`$/M` near zero. Do not add peak logic to a schedule estimate or a cost doc.

**Expiry.** Caches last 5 minutes (`cache_write_5m`; an hour is available). A turn
after an idle gap re-bills the cached prefix at input price — at 330k roughly
`$0.04`, about 13× a normal turn and ten times what a three-turn delegation saves.

Four consequences are now written into `AGENTS.md`, the installer's paste block
and `/delegate`:

- **Only delegate where it is a cash win**, with `N*` re-derived from the export.
- **Bulk reads are the exception**: their output would sit in the main prefix and
  be re-read forever, so they are worth delegating at `N = 1`.
- **Caches expire in 5 minutes**: do the work in one stretch rather than resuming
  a huge session once an hour.
- **Turn-level beats token-level.** `--quiet` and `--brief` are worth fractions of
  a cent; the commit-time trigger and `--also` are worth whole turns.

`/plan-review` ships with this: a read-only `plan-reviewer` agent that returns
`ready | needs-work` with blockers, missing prerequisites, sequencing and
acceptance gaps in at most 15 lines, and a command that decides whether to run it
in main (a two-file change) or delegate it (when it must read the tree). Its
findings belong in the PR body as a checklist — a review nobody can see the
result of is indistinguishable from one that never ran.

What to do: re-paste the AGENTS.md block again. Add `/plan-review` before work
that spans three files or adds a config surface.

The new `/delegate` command turns that into a checklist: decide whether the task
is mechanical, write the brief (repo path, acceptance check, what not to do,
report cap), launch a fresh subagent, then judge the result here rather than
trusting "done". It refuses the three cases where delegation is wrong — history
dependence, a judgement call, and a single command.

What to do: re-paste the AGENTS.md block from the installer output (step 1). The
installer never rewrites `AGENTS.md`, so this stays manual by design.

### 20. Cost: fewer turns, less noise on a green run

Four changes, all about what a normal session pays every time rather than what it
pays once.

- **`find-reuse --also "<job>"`** answers several jobs in one invocation. Creating
  three components used to cost three turns; the registry is built once either
  way, so the extra jobs are nearly free. `--json` returns an array when more than
  one job is given.
- **`find-reuse --list --brief`** prints modules and counts instead of one line
  per export with its summary. On the kit that is ~313 tokens against ~6,400 —
  the "is there anything close?" question no longer costs more than the browsing
  it replaces.
- **Quiet hooks.** The pre-commit advisory reports (duplicates, import boundary,
  the JSX-only surface note) printed ~285 tokens on every commit; `--quiet` keeps
  the verdict and counts and prints the detail only when something fails. A green
  commit now costs ~55 tokens of gate output.
- **`upgrade-check` caches the npm answer for an hour** in
  `.anti-slop/upgrade-check.json` (`--fresh` bypasses). The second run is instant
  and identical.

What to do: nothing. The flags are additive; the hooks pick up `--quiet` next
time `install-hooks.mjs` runs.

### 21. Read-only is a role, not a coordinator default

A coordinator that cannot edit "must delegate every change" sounds like
enforcement, but it loses money at the most common shape. At export-derived rates
a warm 330k turn is ~`$0.003`; forcing one edit through a read-only coordinator
costs a brief turn, the subagent's uncached cold start (~`$0.0024` for 20k) and a
review turn — ~`$0.0084`, **~2.8× the same edit done in place**.

The ratio gets *worse* as the cache discount deepens, not better: the main turn
benefits from cached reads while the subagent's first turn is all input-priced, so
a cheaper context makes the fixed cold start a larger share. Delegation only
breaks even once a job needs ~2.2 turns at 330k, so the prohibition makes every
one-turn job pay the loss.

It is also only half-enforceable: denying `edit`/`write` leaves `shell` and Code
Mode able to write files, and closing those leaves the coordinator unable to
diagnose anything.

So the kit keeps the threshold rule and treats read-only as a **role**:

- `plan-reviewer`, `code-reviewer`, `secure-triage` and `reuse-guru` deny `edit`
  and restrict `shell` — their output is a verdict, never a patch.
- The coordinating session keeps edit rights.
- `agent-roles.test.mjs` holds that line for the kit's own agents: every shipped
  agent must be a `mode: subagent` with `edit` and `shell` denied.

**That test does not run in your repo.** It is kit-only-guarded, so an adopter
gets the prose in the AGENTS.md block and nothing else — the block is never
auto-applied either. Write your own check, or accept that the role split is a
convention there.

The edit-share measurement (editing in the coordinator versus subagents) belongs in
the cost review, not in the kit: it is a usage metric, and the kit has no
telemetry.

What to do: nothing. If you ship your own builder subagent, the test only checks
the kit's agents, so a writable agent of yours is fine.

### 22. The lean target is priced against what lean owns

`measure-context --compare` failed on a correct lean install when the repo's own
`AGENTS.md` was large (#89). The check compared the *whole* always-on set against
half the default, but lean owns exactly one lever: it stops loading the digest.
The repo's `AGENTS.md` and the skill/command/agent metadata are a floor the
installer never changes.

Reported shape: standard 3854 tok, lean 2577 (67%), of which the digest was 1277.
Getting under half would have meant deleting ~650 tok of the repo's own
instruction file — not the kit's to touch, and impossible by adoption.

`--compare` now prints three lines — standard, lean, and the digest saving with the
remaining floor — and exit 1 only when lean stops removing the digest (a mode
regression) or the target is reachable and missed. When the floor is already above
half it says so and exits 0:

```
standard   3854 tok
lean       2577 tok  (67% of standard)
digest     1277 tok  (the only part lean removes; floor 2577 tok = AGENTS.md + metadata)
[note] target unreachable here: lean can remove 1277 tok and no more, ...
```

A red check that cannot be fixed is worse than no check: it trains people to
ignore the next one, which is exactly what happened with the hook false positive
in 0.7.3.

### 23. The AGENTS.md protocol is detected by a marker, not by its prose

`upgrade-check` decided whether a repo had the protocol block by grepping two
literal phrases from inside it (`find-reuse`, "before creating anything"). That is
the same defect as #88 and #89 in a third place: the check encodes the current
wording, so rewording the block — which 0.7.1 did — makes every adopter look like
they are missing it.

The paste block now carries an explicit marker, and detection accepts three
signals, newest first:

```markdown
## Anti-slop skills
<!-- anti-slop:protocol v1 — keep this line; upgrade-check looks for it -->
```

1. `<!-- anti-slop:protocol … -->` — current installs;
2. the `## Anti-slop skills` heading — installs from before the marker;
3. the old phrase pair — older still.

So existing pastes keep counting as current, and the marker survives any future
rewording. If you edit the block, keep the marker line: it is the contract, not a
comment.

What to do: re-paste the block when convenient to pick up the marker. Nothing
breaks if you do not — the heading fallback covers installs that predate it.

### 24. Two more checks now key on a contract, not on a shape

- **Hooks carry `# anti-slop:hooks v1`.** `upgrade-check` recognises a current
  hook by that marker, with the old gate-name checks as fallback for hooks
  installed before it. Bump the version in both hook templates when the hook
  shape changes; detection then needs no new regex, which is how #88 happened.
  A locally edited hook keeps the marker and still counts as current.
- **`package-files` walks the installer's import graph.** The old test asserted
  a hand-written list of runtime files was shipped, which is why 0.1.7–0.1.12
  could ship without `presets/`: nobody added the entry. The test now follows
  every relative import from `install.mjs` and fails if a reachable module is
  absent from `package.json` `files` — verified by removing an entry and
  watching it fail.

Neither changes behaviour for an adopter.

### 25. Three checks stop being able to stay green for the wrong reason

No behaviour change for an adopter in normal use. All three make a green run mean
something, which is the risk left after four releases of loosening checks:

- **The #88 and protocol-marker tests assert the advisor ran.** Both previously
  asserted absence only, so a crash on import printed neither phrase and both
  passed. They now require `status: 0` and the `[upgrade] installed` line first.
- **`check-ui-guidelines` says it is report-only.** With no rule set to `error`
  (the shipped config, and the starter config) every finding is a warning and the
  exit code is always 0. It now prints that, with the config key to promote a
  rule, instead of letting a green run read as coverage.
- **`--compare` fails on mode drift.** The token-arithmetic branch is unreachable
  by construction (lean's total *is* the floor), so it has a real invariant now:
  `kit-version.json`'s recorded mode must agree with whether `opencode.json`
  registers the digest. Recorded `lean` but still registered, or recorded
  `standard` but not registered, is exit 1 with the fix named. A repo with no
  readable `opencode.json` is skipped, not guessed at.

What to do: nothing. If `--compare` starts failing, it is telling you the config
and the marker disagree — re-install in the recorded mode, or record the mode you
actually run.

### 26. The cost advice now leads with the lever that moves the bill

The measured bill says the first two levers dominate and the rest is rounding:

1. **The model's cached-read price.** GLM 5.3 Flash billed `$0.034` per 1M of
   context against DeepSeek V4.1 Flash's `$0.0075` — 4.5× — while input and output
   prices were close. That one model line was 45% of a 30-day bill.
2. **Average context per request.** Every turn multiplies the cached-read price by
   the prefix. Lean context moved 4,100 → 1,715 tokens per request, which is real
   but ~`$1.50` a month on a heavy account at these rates.
3. **Gate runs and output flags.** `--quiet`, `--brief`, per-gate `--summary` and
   the delegation break-even are third-order. The batched gate already removed the
   turn that mattered.

`AGENTS.md` and the installer's paste block now say this first, before the gate and
delegation rules. The delegation guidance is unchanged in substance; it is just no
longer presented as the main lever. #45 (lean context) is deprioritised
accordingly, not rejected: it is a second-order saving, not a reason to complicate
skill routing.

If you want cost compliance rather than intent, the missing instrument is a visible
per-session count (edits in the chair vs delegated) — the kit has no telemetry and
will not add any.

### 27. The installer reports a missing read-only role statement

`agent-roles.test.mjs` is kit-only, so in an adopter repo the role split is prose
and nothing notices when it is absent. `install.mjs` now checks `AGENTS.md` for the
marker `<!-- anti-slop:roles v1 -->` (or the pre-marker sentence) and, when it is
missing, prints the gap once with the exact line to add:

```
[note] AGENTS.md does not state the read-only role, and nothing in your repo
       enforces it (the kit test is kit-only). Add this line to your kit section:
       <!-- anti-slop:roles v1 --> Read-only is a role: reviewer/plan-reviewer/triage
       agents deny edits; the session doing the work keeps them.
```

The installer still never edits `AGENTS.md`. A repo with no `AGENTS.md` gets no
note, because the paste-block instructions already cover that case.

### 28. Repo-owned gates, and a baseline that cannot silently grow

Two additions that let a repo extend the batch without editing the vendored
runner, and close the one hole the ratchet left.

**`gates.extra`.** `run-gates.mjs` reads `anti-slop.config.json`:

```json
{
  "gates": {
    "extra": [
      { "name": "ui-contract", "script": "scripts/check-ui-contract.mjs", "args": ["--staged"] }
    ]
  }
}
```

Entries are `{ name, script, args?, hook? }`; `script` is repo-relative and runs
with the same node binary, so there is no shell quoting and no Windows path
surprise. They appear in `--list` as `(repo)`, run after the kit gates, fail the
batch like a built-in, and participate in the unchanged-tree skip (the config and
each script are in the fingerprint). An entry that points outside the repo,
omits a name, or names a missing script fails the run instead of being skipped
silently.

This is the answer to "`scripts/anti-slop/*` is checksummed, so I cannot add a
check": keep the check outside that directory and register it here. It also means
a repo-specific gate rides the same batched turn as everything else.

**`baseline-growth`.** `baselineGate` already refuses to *write* a larger
baseline without `--force`, but a hand edit or a forced update could still land,
and no gate compared the committed file against the branch point. The new gate
does exactly that:

- base is `--base <rev>`, else the merge base with the upstream branch, else
  `HEAD~1`;
- totals are compared per section (numbers, `{ kind: count }` maps, and identity
  lists all count correctly);
- growth fails, naming each section and its delta; shrink passes;
- no baseline, no parent/upstream, a missing base blob (shallow clone) or an
  unparsable base is **reported and passes**, never a false failure.

For PR checks in CI, check out with full history (`fetch-depth: 0`) so the merge
base exists; without it the gate says it cannot compare and stays green, which is
honest but not useful.

What to do: nothing unless you want a local gate (add `gates.extra`) or rely on
the ratchet (the new gate is in the batch automatically). Do not grow the
baseline to absorb new debt; that is the one thing it exists to prevent.

### 29. A cheap pre-flight, before a spec rather than before code

`reuse-guru` already answered "use X or build new", but only when `/reuse` was
invoked, and `/reuse` always spent a decision-model call plus a subagent run.
Nothing ran before a spec was written, which is the moment the decision is
cheapest to act on.

`find-reuse.mjs --preflight "<job>"` is the ladder:

1. **lexical** — free, offline. A strong match that clearly leads is `reuse`; an
   empty registry is `new`; anything else is `ambiguous`, never a confident
   `new` (a paraphrase wrongly called new is the expensive error).
2. **embeddings** — only when `reuse.embedding.enabled` and the free pass was not
   decisive.
3. **one decision-model call** — only after 1–2 fail to decide, and cached by job
   and candidate set. The default model is never used.

It returns `reuse` / `ambiguous` / `new`, a `best` entry and up to two
alternatives, and a `tier` saying what was spent. Exit is always 0.

`/preflight` is the workflow around it: the **coordinating agent** runs it before
writing a spec for a new surface/capability, records `@reuse verdict=… best=…` in
the spec header, and escalates to `reuse-guru` only on `ambiguous` — because that
is the case where someone has to read the candidates. The designer receives the
verdict instead of re-litigating "new"; the builder never runs it.

Timing matters: run it on the first write to a new surface. Not for edits inside
an existing component (that is an extend), not for refactors, not for style
tweaks.

What to do: nothing. Existing behaviour is unchanged; `--preflight` and
`/preflight` are opt-in, and the AGENTS.md block now has the one-line rule.

### 30. `@chrome`: the presentation contract, with the vocabulary left to the repo

`bot_factory_electron` proved the split on 17 modals: declaration is deterministic, taste is review. The kit now ships the mechanism and not the vocabulary.

A dialog declares a role:

```ts
/**
 * Delete a session.
 * @surface session.delete - Delete a conversation.
 * @chrome confirm
 */
```

and the repo maps roles to shells:

```json
{
  "chrome": {
    "src": "src",
    "roles": {
      "confirm": { "shell": "components/ui/ConfirmDialog" },
      "form":    { "shell": "components/ui/CreateDialog" },
      "detail":  { "shell": "components/ui/DialogShell" },
      "review":  { "shell": "components/ui/DialogShell" },
      "custom":  { "reasonRequired": true }
    },
    "ignore": ["components/ui/**"],
    "rules": { "chrome.declared": "error" }
  }
}
```

Rules, all source-decidable and `warn` by default:

- `chrome.declared` — a file that uses the primitive (default `DialogContent`), or matches `chrome.require`, declares a role;
- `chrome.role-known` — the role exists in `chrome.roles`;
- `chrome.shell-import` — a role with `shell` imports or renders that shell;
- `chrome.custom-reason` — a role with `reasonRequired` carries `@chrome custom(<why>)`;
- `chrome.wrapper-copy` — a file that uses a shell does not also copy the primitive (the bug that produced 17 dialogs with three chromes);
- `chrome.shell-structure` — **off by default**: on configured shells, require a header marker, a footer marker and a scroll class. The names are design-system-specific, so it ships with shadcn-style defaults and does nothing until you enable it and set `chrome.shellStructure`.

Wrapper-only files (imports a shell, renders no primitive) are exempt from `chrome.declared`: their chrome comes from the shell. `ignore` uses the kit's scan-relative glob convention. `--report` prints the inventory grouped by role with `file:line` and custom reasons.

No `chrome.roles`, no contract, and the gate is inert — so upgrading cannot break an adopter.

What deliberately did **not** go upstream: the JSX-skeleton duplicate arm (a ~20-token header/body/footer window fires on every card list, and the contract removes the failure it targeted), opacity-normalised class literals (`border-border` vs `/60` is often deliberate), and `ui.nested-surface` (needs the surface graph, not a line scan). They stay local until a second repo has labels to tune against.

What to do: nothing, unless you want the contract. Start with `chrome.declared` as a warning, tag the existing dialogs, then promote it to `error`. Keep structural taste with the reviewer.

### 31. A gate verdict needs a settled tree, and an upgrade needs one commit

A two-session day produced both halves of this: one session read duplicate counts while the other was mid-edit (1010 → failed, then 996 unchanged, two minutes later), and an upgrade was left uncommitted, which the next run would read as adopter edits.

**No verdict on a moving tree.** `run-gates` hashes the tree before and after the run. If it changed, the run prints `tree changed during the run (before -> after)` and exits 0 without recording a skip state — even if a gate had failed on the moving tree, because that red is not a fact. `--json` returns `treeChanged: true`. The alternative (read HEAD + index only) hides real working-tree state; measuring and refusing to conclude is the honest version.

**`--staged` is the hook, manually.** `run-gates --staged` runs exactly the pre-commit sequence on staged code: modularity + docs on the staged files (blocking), the import report, the surface gate (blocking), the reuse trigger and the duplicate report. The pre-commit hook now calls that same command, so a manual check and the commit cannot drift apart. Hook marker is `# anti-slop:hooks v2`; v1 hooks are still recognised, and re-running with `--hooks` refreshes them.

**The installer names a dirty upgrade.** After an upgrade in a git repo, any kit-owned file the run changed and left uncommitted is listed:

```
[note] the upgrade left 3 kit-owned file(s) uncommitted:
       .opencode/skills/verify-clean-code/SKILL.md
       ...
       Commit them as one "upgrade to 0.7.10" commit before the next upgrade.
```

An uncommitted upgrade is indistinguishable from an adopter edit to the next manifest, so it becomes `.kit-new` noise. One commit per upgrade is the rule; the installer does not touch your git state.

**The paste block says both.** "Run it on a settled tree" and "commit a kit upgrade as one commit" are now in the AGENTS.md block, because neither is discoverable from a successful run.

What to do: nothing required. Run `npx opencode-anti-slop@latest --hooks` once if you want the simplified pre-commit hook; the old one still works.

### 32. Session claims, read side only (EXPERIMENTAL)

Two sessions sharing a checkout need to know what the other is editing, but a lock would be the wrong shape: the kit's rule is that cross-session state never blocks. This ships the **reader**, not the writer.

Format (v1), one file per owner so two sessions cannot lose each other's writes:

```
.anti-slop/claims/<sha256(owner)[:12]>.json
```

```json
{
  "version": 1,
  "owner": "ses_abc123",
  "handle": "cost-session",
  "updatedAt": "2026-12-06T14:03:00Z",
  "claims": [
    {
      "paths": ["src/features/billing/**", "src/components/InvoiceDialog.tsx"],
      "note": "billing slice",
      "expiresAt": "2026-12-06T14:12:00Z"
    }
  ]
}
```

`claims.mjs` validates it, ignores expired entries silently, reports an unreadable file once, and matches a claimed path as an exact file, a directory prefix, or a glob. `--list` shows live claims; `--check <paths>` shows the ones covering those paths; `--json` gives either to a harness. `--owner` (or `ANTI_SLOP_OWNER`) skips the caller's own claims.

Integration: `run-gates --staged` (and therefore the pre-commit hook) prints one advisory line per *live foreign* claim that covers a staged file:

```
[claim] cost-session is editing src/features/billing/** (expires in 4m); overlaps src/features/billing/x.tsx
```

Rules, both sides:

- the kit **never** writes, prunes or deletes a claim, never changes an exit code because of one, never treats one as permission to skip a gate, and never includes claims in the tree hash or skip state;
- the writer (Agent_ in the reference setup) claims the slice it edits, not the repo, refreshes every 1–2 minutes, uses a TTL of at most 10 minutes, releases on commit or exit, and writes only its own file.

The authoritative concurrency check remains the settled-tree hash. A claim is coordination; the hash is measurement validity. `.anti-slop/` is gitignored and excluded from that hash, so claim writes cannot themselves cause "tree changed".

What to do: nothing. No claims means no warnings, and the reader is inert without the directory. The schema may change while this is experimental; unknown fields are ignored.

### 33. The baseline write path cannot silently drop sections

A repo shrank `duplicates` by snapshotting to a temp file, diffing it, then copying it over `anti-slop.baseline.json`. The copy dropped `classLiterals`. The proximate cause was the procedure; the kit's contribution was that the safe path was non-obvious and the unsafe one silent. Precisely: the growth guard was inert because `previous === null` at the temp path, not merely because the file was fresh.

**Write the repo baseline; it merges.** `saveBaseline` preserves every other top-level section, and `baselineGate` sees `previous`, so the growth guard runs. The safe loop is:

```sh
node scripts/anti-slop/check-duplicates.mjs --update-baseline --dry-run
node scripts/anti-slop/check-duplicates.mjs --update-baseline
git diff anti-slop.baseline.json
```

**`--dry-run`** requires `--update-baseline` (alone it exits 2). It prints old → new totals, how many files would improve or grow, and whether the file set moved; it writes nothing and exits nonzero exactly when the real run would refuse. Three outcomes, mirroring the real run: would-write (0), would-write-with-warning (0), would-refuse (nonzero). No separate `--check`.

**A non-default write target is refused.** `--update-baseline --baseline elsewhere.json` fails unless `--force`, naming the resolved absolute target and the sections the repo baseline has that the snapshot would not. Path comparison is `path.resolve` plus a case-insensitive compare on win32, so `./anti-slop.baseline.json` and the default are the same file. The path guard runs **before** the growth guard, because a structural write problem outranks a count problem; with `--force`, the output says which guard was bypassed:

```
[warn] writing a standalone snapshot to C:\...\dupes.json (--force); it holds only "duplicates".
[warn] baseline grows 954 -> 980 duplicated line(s) (--force accepted).
```

**Config identity.** The duplicates section records the scan shape that produced it — only fields that change what is counted:

```json
"config": { "src": "src", "minTokens": 50, "includeTests": false, "ignore": [] }
```

`ignore` is sorted before comparison so a reorder does not warn. `threshold` is deliberately absent: it is a ratio failure policy (`run-gates` pins it to 0), so it changes whether a run fails, not what is counted, and stamping it made a standalone snapshot disagree with every gate run while the total was identical. On read, only the fields the current version stamps are compared, so a 0.7.12 stamp that still carries `threshold` is ignored rather than warned about; a counted-set change (`minTokens`, `src`, `includeTests`, `ignore`) still prints one warning that the delta is not comparable. Optional field; existing baselines keep working. Repo-owned gates that copy the `--update-baseline` pattern do not inherit this automatically — they would need to call `baselineGate` or port the same branch.

**The hint strings changed.** "Consider `--update-baseline`" and "snapshot it once" now say "review with `--dry-run`, then snapshot". The flag is not the incentive; the message is.

What to do: nothing. The default path behaves as before; `--dry-run` is additive; a custom baseline path needs `--force`, which is the deliberate opt-in.

### 34. Verify

```sh
node scripts/anti-slop/upgrade-check.mjs
node scripts/anti-slop/find-reuse.mjs --list
node scripts/anti-slop/reuse-scope.mjs --base HEAD
npm run gates
```

### 35. New installs are armed; existing configs are untouched
A fresh install could not fail on UI: every rule defaulted to `warn`, so the gate printed findings and exited 0, and in a batch run that read as coverage. Two installs were reported green for weeks over a UI surface the gate never judged.

The **code default stays `warn`** — flipping it would turn every existing adopter red on an upgrade for a heuristic rule they did not touch. What changed is the **starter config**: `presets/default/manifest.json` now ships

```json
"uiGuidelines": {
  "src": "src",
  "rules": {
    "ui.outline-none": "error",
    "ui.transition-all": "error",
    "ui.icon-button-label": "error",
    "ui.click-div": "error",
    "ui.paste-blocked": "error",
    "ui.img-alt": "error",
    "ui.img-dimensions": "error",
    "ui.zoom-disabled": "error",
    "ui.ellipsis": "error",
    "ui.drag-affordance": "error",
    "ui.reduced-motion": "error",
    "ui.hardcoded-intl": "error",
    "ui.min-w-0": "error",
    "ui.class-list-bulk": "warn"
  }
}
```

Thirteen rules are defects — a missing `alt`, a disabled zoom, `outline-none` with no focus ring. `ui.class-list-bulk` is advice and stays `warn`.

`anti-slop.config.json` is only written when the target has none, so **an upgrade does not rewrite your rules**. Adopting the new default means copying that block into your config, then:

1. set the rules that do not apply here to `off` (not `warn` — `warn` is noise);
2. `check-ui-guidelines.mjs --update-baseline --dry-run`, then `--update-baseline`, so existing findings become recorded debt instead of a red build.

A new install with pre-existing findings is red on the first run by design. That is the state you want: it fails until someone decides, rather than passing while checking nothing.

`check-ui-guidelines` also stopped reporting a zero-file scan as a pass: `uiGuidelines.src` pointing at a directory with no `.tsx/.jsx/.html/.css` now prints `[inert]` and names the source, instead of `[ok] 0 finding(s) in 0 file(s)`.

### 36. An empty reuse registry no longer answers "new"

`find-reuse` builds its registry from `reuse.src` (default `src`). When that path holds no components the registry is empty, and every query returned `verdict: new, reason: "no listed entry does this job"` — a confident "nothing like this exists" over nothing scanned. The kit's own repo hit this: its code lives in `scripts/`, so `find-reuse` had answered "new" for months.

- It now prints `[warn] the reuse registry is empty: nothing under '<src>'; every verdict is "new" for that reason alone` on stderr, and the advice reason says the same.
- `--json` gains `registry: { entries, src }`, so tooling can tell a real "new" from an unscanned one.
- `upgrade-check --doctor` warns when the registry is empty and prints the entry count on its `reuse` line.

Set `"reuse": { "src": "..." }` when your code is not under `src/`. `scripts/anti-slop` is the kit's own setting.

### 37. The batch says what it could not judge (#91, #92)

"14 gates passed" used to mean ten gates looked at something and four scanned
nothing. The batch now carries an **arming contract** instead of inferring from
prose: each gate prints one line

```
[arming] {"state":"inert","reason":"no-contract","scanned":0}
```

and `run-gates` classifies every gate from it.

| State | Means |
|---|---|
| `armed` | scanned something it can judge; a defect would fail |
| `inert` | nothing it can judge: no JSX, no contract, no baseline, no UI files |
| `report-only` | scanned, but no rule can fail (every rule at warn, or `--report-only`) |
| `skipped` | declined to run (missing dependency, no service) |
| `unknown` | printed no arming line - **never** counted as armed |

```
[gates] 12 gates: 7 armed (modularity, imports, docs, duplicates, encoding, docs-links, affordances),
        5 inert (class-literals, surfaces, ui-guidelines, chrome, baseline-growth),
        0 report-only, 0 skipped, 0 unknown in 2.7s (tree 3a3b7d1d).
```

- `--json` carries `arming: { "<gate>": { state, reason, scanned } }`.
- `--list --json` lists the batch (`name`, `script`, `hook`, `extra`) without
  running anything, so tooling can ask what would run.
- Hooks set `ANTI_SLOP_ARMING=off` for the staged subset, so commit output stays
  quiet; the line is for the batch, not the human.
- Extra gates written before this contract still work: their `[inert]` text is
  read as a fallback, everything else is `unknown`.

**A skip fails the batch unless you allow it.** A repo-owned gate prints
`[skip]` and exits 3 when it declines to run; both are required, so a gate that
already used exit 3 for a failure keeps failing. Accept it deliberately:

```json
"gates": { "allowSkips": ["demo-css"] }
```

or pass `--allow-skips` for a one-off run. Otherwise:

```
[x] 1 gate(s) declined to run and are not allowlisted: demo-css
    Accept it deliberately with gates.allowSkips in anti-slop.config.json,
    or pass --allow-skips for a one-off run. A skip is not a pass.
```

The installer also says one line when `gates.extra` is non-empty: the kit's CI
workflow installs nothing, so a dependency-backed gate must be mirrored in a
repo workflow (see `anti-slop-setup`, step 4).

Skips are left out of the recorded pass state, so an unchanged-tree rerun does
not inherit a pass it never got.

### 38. An on-call reviewer, and a skill for arming the install

Two additions, both inert until you use them.

**`goat-code-reviewer`** is the expensive second pass for a release, a security
boundary or a gate/installer contract. It is strictly opt-in — the installer
asks (default **no**) and a default install does not carry it, because an
expensive reviewer nobody asked for is a bill. Install it with a pinned model:

```sh
npx opencode-anti-slop@latest --goat-reviewer opencode/gpt-6.2-astra
```

or answer yes at the prompt. `--no-goat-reviewer` silences the question. The flag
writes the model into the installed agent file. To pin a model per checkout
without touching the shipped file, use the config override:

```json
"agent": { "goat-code-reviewer": { "model": "<provider>/<model>" } }
```

Prefer the `opencode/` provider for examples and defaults: it needs no separate
API key, and a subscription-backed model can be pinned the same way. It is a
read-only subagent like the others, dormant until invoked:

```text
@goat-code-reviewer review the diff against <base>
```

**`anti-slop-setup`** is a skill for the step after installing: name the gates
that will be inert here, prove one semantic call, gate generated artifacts under
`gates.extra`, wire CI parity, canary every gate, and record the result with
`upgrade-check --doctor`. Load it after an install or upgrade; it is the checklist
this kit's own release process now follows.

`upgrade-check --doctor` (also new) audits install-level facts a gate batch
cannot see: kit files present, a workflow that actually runs the gates, formatter
drift, semantic reuse configured without a credential, an empty reuse registry.
Advisory by default, `--strict` exits 1 on a defect, `--json` includes it.

What to do: nothing. Both are additive, and a default install behaves as before.

### 39. `--summary` on every list-printing gate (#46)

`check-duplicates` and `check-ui-guidelines` already had `--summary`; the other
eight list-printing gates now honour it too:

```sh
node scripts/anti-slop/check-docs.mjs --summary
node scripts/anti-slop/check-modularity.mjs --summary
```

or set it once for the repo, which is what a hook sees:

```jsonc
"output": "summary"
```

- Counts come first; the detail list is capped at ten rows, and the tail is
  mandatory — the unit follows what the gate listed, never a generic word:
  `  5 more file(s) hidden - run without --summary to see them`
  (`violation(s)`, `surface(s)`, `collision(s)`, `literal(s)`, `problem(s)`).
- `--no-summary` overrides the config for one run.

**A summary changes rendering only.** The scan, the severities, the arming line
and the exit code are identical in both modes — a summary can hide a sibling,
never a failure. If you script against gate output, read the exit code and the
`[arming]` line, not the row count.

### 40. Arming on every path that judges, deny rules that match, line endings that are not edits

Ten reports from adopters, all in the seam between 0.7.14's contracts and real
repos.

**A baselined gate said nothing.** `docs` and `modularity` called
`reportArming` only on the no-findings path, and `check-class-literals` only
when it found nothing. A gate whose findings a baseline accepted exited 0
having scanned and judged, and the batch called it `unknown` (#93, #94, #96).
The arming line now prints once, before the verdict, on every path that judges:
`docs`, `modularity`, `class-literals`, `docs-links` and `affordances` (the last
under `--report-only`, where it can exit 0 with findings).

**`generate-component-index --check` emits arming** (#98), so listing it in
`gates.extra` no longer adds a permanent `unknown` to the summary. A writer run
(no `--check`) is a generator, not a check, and stays silent by design.

**Line endings are not a local edit** (#99). `kit-files.json` now hashes text
with CRLF folded to LF, so a Linux checkout or `core.autocrlf` clone matches the
manifest instead of reporting every unmodified kit file as `[keep] ... edited
locally`. Manifests written by 0.7.14 or earlier hold raw-byte hashes and are
still matched, including the CRLF form of an LF file, so the fix does not turn
every existing install into a conflict. The next upgrade rewrites those entries
in the normalised form.

**`imports.deny` rules are repo-relative, and now they match.** The graph was
keyed scan-relative (`shared/x.ts`) while the documented rules are repo-relative
(`src/shared/**`), so with the default `imports.src` every starter rule was
inert: the gate reported "5 layer rule(s)" and enforced none of them (#101).
Both forms are matched now, so rules written against either convention fire, and
the violation line prints the repo-relative path. Add a canary import across a
forbidden boundary once, and watch the gate fail, before you trust the rule set.

**A failing gate now says it armed.** `encoding`, `imports`, `baseline-growth`,
`docs` (the no-baseline findings path), `docs-links` and `affordances` printed
the arming line only on their success path, so a red run reported `unknown` —
the one moment the line is needed (#102). It prints before the verdict now.

**The hook refresh runs the new installer.** `--hooks` used to spawn the
target's copy of `install-hooks.mjs`, so a kept (edited or legacy) copy wrote the
old hook and left `.git/hooks/pre-commit` stale (#100). It runs the kit's copy
with the target as the working directory, so the hook you get matches the kit
you installed.

**`npx opencode-anti-slop upgrade` never existed.** The 0.7.14 release note said
to run it; the CLI takes a target directory, so `upgrade` was parsed as a path
and failed with `Target directory not found` (#95, #97). The note is corrected,
and that error now explains the real invocation:

```sh
npx opencode-anti-slop@latest . --dry-run   # plan
npx opencode-anti-slop@latest .             # apply
```

### 41. The generated catalogs can be checked, and `--write` will not blank them

`docs/SURFACES.md` and `docs/AFFORDANCES.md` are rendered views of the
`@surface` / `@affordance` tags in source. Nothing checked them against the
tags, so they drifted silently; and `--write` overwrote unconditionally, so a
misconfigured `src` could replace a real catalog with an empty table.

Both gates now have `--check`:

```sh
node scripts/anti-slop/check-surfaces.mjs --check
# [ok] docs/SURFACES.md matches (12 surfaces).
# or
# [x] docs/SURFACES.md is stale: the tags say 13 surfaces, the file has 12.
#     Run `node scripts/anti-slop/check-surfaces.mjs --write` and commit the result.
```

A missing file, a count change, and a same-count content change (renamed
capability, changed summary) all fail and name the command to fix them; CRLF vs
LF is not stale (same rule as the component index). `--check` prints one arming
line (`armed`, with the scanned count), so it can sit in `gates.extra`:

```jsonc
"gates": {
  "extra": [
    { "name": "surfaces-doc", "script": "scripts/anti-slop/check-surfaces.mjs", "args": ["--check"] },
    { "name": "affordances-doc", "script": "scripts/anti-slop/check-affordances.mjs", "args": ["--check"] }
  ]
}
```

They are still **not auto-written** by hooks or CI: a hook that rewrites tracked
files during a commit causes staged/unstaged confusion, and a bad `src` would
blank the file. Instead `--write` refuses to replace a non-empty catalog from a
scan that found nothing unless `--force` is given:

```
[x] refusing to blank docs/SURFACES.md: the file has 12 surfaces but the scan found none under 'src'.
    Check the configured src; if the removals are real, pass --force.
```

So the workflow is: change tags → `--write` → commit; CI (with the check gate)
tells you if you forgot.

### 42. `ui.class-list-bulk` sees class constants, templates and `.ts` helpers; Tailwind v4 `@utility` guidance

`ui.class-list-bulk` used to inspect only literal `className="..."` strings on
tags, so a long Tailwind chain moved into a constant, a template literal, or a
`.ts` helper disappeared from the gate. It now:

- scans `.tsx`, `.jsx`, `.ts`, `.html` and `.css` (a `.ts` helper exporting
  `CTA_CLASS = '...'` is caught as a `class string` finding on the line of the
  constant);
- resolves `className={IDENT}` to a same-file `const IDENT = '...'` and reports
  once, at the tag (`className={CTA_CLASS} with 14 utility classes`);
- counts only the **static** tokens of a template literal (`className={`flex
  ... ${active ? 'ring-2' : ''}`}`), so interpolation-only templates and
  `cn()`/`cva()` alternatives are not flagged;
- filters literal strings by Tailwind family match (≥ 60% of tokens, ≥
  `bulkClassTokens`, default 14), so prose and ordinary messages are not
  flagged.

The rule is still `warn` in the starter config; adopters can promote it to
`error` per repo. The finding message and `styleAdvice` now name the
`layout-composition` skill, which gained the Tailwind v4 section: one
`@utility` per concern with `@apply` (`field`, `label`, `caption`, `heading`,
`row`, `btn`), composing semantic utilities in markup instead of a monolith
utility, and the anti-pattern `const CTA_CLASS = 'btn ... lg:...'` (Tailwind 3
uses `@layer components` instead). No config change is needed; upgrade the
copied skill and scripts with the installer as usual.

### 43. Select/combobox is an owned affordance; vendored `ui/` is exempt; `controlOwners` pins the canonical wrapper

`check-affordances` had no select/combobox signature, so two app-level select
wrappers - one around a headless primitive, one around native `<select>` - both
passed green. It now recognises:

- raw `<select>` (not a `<Select>` wrapper), `role="combobox"`,
  `role="listbox"`, `aria-haspopup="listbox"`, and their `setAttribute` forms;
- imports of `affordances.primitiveImports`, e.g.
  `["ui/select", "ui/combobox"]` (matched as path suffixes, so
  `@/components/ui/select` counts) — the importer is a wrapper around the
  primitive and must be owned once.

A second owner of the same `@affordance` capability fails (existing collision),
and an untagged implementation fails as before. **Vendored `ui/` directories
are exempt** from the untagged check, like `@primitive` blocks for surfaces —
`components/ui/select.tsx` is the primitive layer, not an app-level wrapper.
`reuse-scope` now also triggers on a new component file that introduces any
registered signature, including configured primitive imports; vendored `ui/`
files are skipped.

To pin one canonical wrapper per control (optional, rejects raw controls and
direct primitive imports everywhere else even if they carry another tag):

```jsonc
"affordances": {
  "src": "src",
  "primitiveImports": ["ui/select", "ui/combobox"],
  "controlOwners": { "control.select": "src/components/Select.tsx" }
}
```

The owner path is matched repo-relative or scan-relative; the owner file is
exempt from the untagged check for that kind (tag it with
`@affordance control.select - ...` so it also appears in the ledger and
collisions). Anything else implementing the kind fails:

```
Control owner violation in components/HeadlessWrapper.tsx: it implements select, but control.select is owned by src/components/Select.tsx.
  Fix: implement the control only in src/components/Select.tsx, or import that owner here.
```

Signatures and policy live in `scripts/anti-slop/affordance-policy.mjs`
(re-exported from `check-affordances.mjs`); no new dependencies.

### 44. The default decision cascade is `jev-1.13-free -> jev-1.16`

`reuse.decisionModels` defaults to `["jev-1.13-free", "jev-1.16"]` (was
`jev-1.14`); `--semantic` usage, the schema default and the README/UPGRADING
examples say the same. A newer OpenCode CLI is needed for the CLI-first adapter
to resolve `jev-1.16` (`Model not found` on older builds); the cascade falls
through to the direct endpoint when a key is configured, and to lexical when
nothing answers. Existing configs that pin `jev-1.14` keep working; delete the
override or set `["jev-1.13-free", "jev-1.16"]` to take the new default.

### 45. The installed `AGENTS.md` block triggers the code reviewer

The setup block (and this kit's own `AGENTS.md`) now includes the review
trigger, so a session does not have to remember `/review`:

```markdown
- Before marking a change complete: run
  `node scripts/anti-slop/review-scope.mjs --base <base>`. When it says
  `[review] needed`, launch the `code-reviewer` subagent via `/review <base>`
  when `review.autonomy` is `auto`, or propose `/review <base>` once and wait
  when it is `ask` (the default). Report its verdict unchanged. Skip when the
  repo has its own review protocol (`review.enabled: false`). Review is
  advisory and never blocks; the gates are the only failing check.
```

- The trigger only fires on `[review] needed`: `ask` (default) proposes
  `/review <base>` once, `auto` launches it. Passing `<base>` keeps `/review`
  on the same diff `review-scope` measured.
- New installs get it in the printed manual block.
- Existing installs: paste the bullet into your `AGENTS.md` kit section. On
  upgrade the installer prints a note when `AGENTS.md` has no review trigger;
  it stays silent when `review.enabled` is `false` (your repo's own review
  protocol) or the trigger is already present.
- `/review` and `review-scope.mjs` still behave the same: advisory, exit 0,
  never a model call from a hook or gate; `review.enabled: false` prints
  `[review] disabled` and proposes nothing.

### 46. Opt-in release gate blocks tags until the reviewed tree has an accepted record

Pushing a `v*` tag used to start a release even when a required `code-reviewer`
run still had open must-fix findings. `review-scope` stays advisory (it never
blocks), but you can opt into a deterministic tag guard in
`anti-slop.config.json`:

```jsonc
"release": {
  "enabled": true,
  "tagPattern": "v*",
  "requireVerdict": "accept",
  "recordDir": ".anti-slop/reviews",
  "baseRef": "origin/master"
}
```

For a tag push the pre-push hook (hook shape `anti-slop:hooks v2`; refresh with
`node scripts/anti-slop/install-hooks.mjs`) reads remote `refs/tags/*` from
git's pre-push stdin (skipping deletions) and runs
`release-review.mjs --tag <tag> --commit <pushed oid>`, so `HEAD:refs/tags/v1`
and alias refspecs are guarded against the commit actually pushed; ordinary
branch pushes are unaffected. The gate:

1. Computes the change set from the merge-base of `baseRef` and the tagged
   commit to the tagged commit using `review-scope`'s decision logic. If the
   base contains the tag (merge-base equals the tag, e.g. `origin/master` is at
   the tagged commit), it falls back to the tag's parent so a tag on master is
   still scoped rather than empty; set `baseRef` to the previous release tag
   for a full multi-commit release range.
2. Passes when the scope does not need review (e.g. docs-only or a tag with no
   changes since the base).
3. Requires a review record in `recordDir` whose `base` matches and whose
   `tree` equals the **exact tagged tree hash**, with `verdict ===
   requireVerdict` (default `accept`), `mustFix === 0` and `unresolved === 0`.
4. Otherwise fails before git pushes anything, printing the base to review and
   the exact record command.

After `code-reviewer` returns, record the verdict:

```sh
node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0
```

- **Tree identity is exact.** The record names the git tree hash of the
  reviewed working tree (a clean tree equals `HEAD^{tree}`; dirty tracked and
  untracked changes are hashed via a temporary index without touching your
  real index). Applying a fix after review changes the tree hash, so the old
  record stops matching; review the fixed tree and record `accept` again.
  Git's own line-ending normalisation applies, so CRLF/LF differences git
  ignores do not change the tree hash.
- **Only `requireVerdict` with no open items passes.** `accept-with-fixes` with
  open `mustFix` items is rejected; after fixes, record `accept` for the new
  tree. Set `requireVerdict` to another exact string only if your reviewer uses
  a different final verdict word (and still pass `--must-fix 0 --unresolved 0`).
- **Records are untracked** under `.anti-slop/reviews/` (already in the
  installer's `.gitignore`), so they never pollute diffs. A custom `recordDir`
  must also be gitignored: the working-tree hash excludes `recordDir` so old
  records never change it, and `record-review` prints a warning when the
  directory is not ignored. For a CI release workflow, make the record
  available to the job — upload/download the `.anti-slop/reviews` directory as
  a workflow artifact from the reviewed run, or point `recordDir` at the
  artifact path — then add a blocking step before verify/build:

  ```yaml
  - name: release review guard
    if: startsWith(github.ref, 'refs/tags/')
    run: node scripts/anti-slop/release-review.mjs --tag "${GITHUB_REF_NAME}"
  ```

- `release.enabled` defaults to `false` (opt-in). `review.enabled: false` skips
  the release guard too (the repo has its own review protocol), and
  `release-review.mjs --json` prints the decision for tooling.

### 47. Gates see code they used to skip; hooks go where git runs them

The gates judge stripped source, and the old stripper treated any quote as the
start of a string. One unpaired apostrophe in JSX copy (`<p>You don't</p>`) or a
quote in a regex hid the rest of the file from the modularity and duplicates
gates, which then passed. Source is now lexed in context. Function detection also
covers a brace on its own line and multi-line object return types, and no longer
reads `class A extends Mixin(B) {` as a function.

**Expect new findings on the first full run.** They are existing debt that was
invisible, not a regression. Fix them, or snapshot once with approval:

```sh
node scripts/anti-slop/check-modularity.mjs --update-baseline --dry-run
node scripts/anti-slop/check-duplicates.mjs --update-baseline --dry-run
```

A repo that already has a baseline needs `--force` for the total to grow, and the
baseline-growth gate will name it: that is the owner decision it exists for.

- **Pre-commit judges the commit.** Modularity and docs read staged files from the
  git index (`--staged`), so shrinking a file on disk after `git add` no longer
  passes, and unstaged work in progress no longer blocks a clean commit. Files with
  a non-ASCII name, which the hook used to skip, are now checked. The
  surface gate and the advisory reports still read the working tree. The installed
  hook needs no refresh; it already delegates to `run-gates.mjs --staged`.
- **Worktrees.** `install-hooks.mjs` works from a linked worktree. Its hooks are
  shared by every worktree of the repository, and the run says so.
- **`core.hooksPath` (Husky, lefthook, a global directory).** The installer used to
  write `.git/hooks` and report success for hooks git never ran. It now writes
  nothing, exits 1 and prints the lines to add to your hook manager. `--force` does
  not override this. `upgrade-check` looks in the same place, so it may start
  reporting hooks as missing: they were not running before either.

### 48. Claude Haiku can judge reuse candidates, without OpenCode

`--semantic`, `--deep` and `--preflight` needed OpenCode or a System One key for
their final decision. `reuse.decision` can now name Claude Haiku 5.5 instead,
through a Claude Code sign-in, the Anthropic API or OpenRouter:

```sh
node scripts/anti-slop/setup-decision.mjs
node scripts/anti-slop/setup-decision.mjs --use claude-code
node scripts/anti-slop/setup-decision.mjs --test
```

What to do: nothing, unless you want it. Without `reuse.decision` the
`decisionModels` cascade runs as before and its cached answers stay valid.

- With a Claude provider set, OpenCode is not tried as a fallback: a failure gives
  the lexical answer and a note. Set `opencode` to go back.
- Claude is sent an excerpt of each candidate's code; JEV gets summaries only.
- `--json` output for a Claude decision has `verdict` and `evidence`, an empty
  `probabilities` map and a `null` `probability`.
- `check-surfaces --classify` and `--same-job` still use OpenCode.

### 49. Search for a job in other words

`find-reuse.mjs` takes `--as "<same job, other words>"`, repeatable, and
`--reword`, which asks Claude Haiku for the wordings. Both add at most ten
candidates to the shortlist.

What to do: nothing. Without the flags, results and cached answers are unchanged.

- `--as` rewords one job. `--also` is still for different jobs.
- `--reword` needs `reuse.decision` set to a Claude provider; otherwise it prints a
  note and searches as before.
- `eval-reuse.mjs --reword` adds a reworded row for each provider, and decision rows
  now say how often a right answer was on the shortlist.

### 50. Install for Claude Code

```sh
npx opencode-anti-slop . --target both     # keep OpenCode, add Claude Code
npx opencode-anti-slop . --target claude   # Claude Code only
```

What to do: nothing, unless you want it. Without `--target`, an existing install
stays OpenCode only and gets the same files as before.

- Claude Code files go in `.claude/` and are tracked in `kit-files.json`, so local
  edits survive upgrades like any other kit file.
- If you copied `.opencode/skills` into `.claude/skills` by hand, the first run keeps
  your copies. Add `--force` to replace them.
- `--target claude` in an OpenCode repo leaves the `.opencode/` files where they are.
  Delete them yourself if you no longer want them.
- `--decisions <provider>` saves who judges reuse candidates, on this machine only.

## If something goes wrong

- **“Model is unavailable”** — expected for a free model; the chain should fall
  through. If every model fails, `find-reuse` falls back to lexical and prints a
  note.
- **Surface gate fails on first run** — baseline once, with approval. Do not
  raise the repetition threshold or tag a component with a made-up capability.
- **Installer prompts** — with no TTY it does not; a prompted installation is
  interactive by design.
- **Rollback** — the upgrade is a file overwrite, so `git diff` shows everything.
  `git checkout -- scripts/anti-slop .opencode` restores the previous files; the
  config and hooks were never touched by the installer.
