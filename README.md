<div align="center">

```text
 █████╗   ███╗   ██╗████████╗ ██╗                 ███████╗  ██╗        ██████╗  ██████╗
██╔══██╗  ████╗  ██║╚══██╔══╝ ██║                 ██╔════╝  ██║       ██╔═══██╗ ██╔══██╗
███████║  ██╔══██║     ██║    ██║        ═════    ███████╗  ██║       ██║   ██║ ██████╔╝
██╔══██║  ██║ ╚███║    ██║    ██║                 ╚════██║  ██║       ██║   ██║ ██╔═══╝
██║  ██║  ██║ ╚████    ██║    ██║                 ███████║  ███████╗  ╚██████╔╝ ██║
╚═╝  ╚═╝  ╚═╝  ╚═══    ╚═╝    ╚═╝                 ╚══════╝  ╚══════╝   ╚═════╝  ╚═╝
```

**Stop your AI coding agent from producing slop.**

Agent skills + deterministic checks that force [OpenCode](https://opencode.ai)
and Claude Code (and other AI coding agents) to reuse what exists, compose
instead of rewrite, use React primitives correctly, and keep files modular —
enforced at write time, commit time, and push time.

[![ci](https://github.com/hyperbolictonic/opencode-anti-slop/actions/workflows/ci.yml/badge.svg)](https://github.com/hyperbolictonic/opencode-anti-slop/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/opencode-anti-slop)](https://www.npmjs.com/package/opencode-anti-slop)
![zero dependencies](https://img.shields.io/badge/dependencies-zero-success)

</div>

Built for **React and Node** projects. The gates run on **any JS/TS codebase**;
the skills, commands and reviewers install for OpenCode, Claude Code or both. The
scripts and git hooks are agent-agnostic.

> **Not affiliated with OpenCode.** This is an independent, third-party
> companion — an addition built on the open Agent Skills format, not an official
> part of [OpenCode](https://opencode.ai). It is not maintained, endorsed or
> supported by the OpenCode team, and any bug here is the kit's, not theirs.
> OpenCode is a great product; this kit exists to make it better still.

For reuse, `find-reuse` runs lexically by default — free and offline — and adds
`--deep` (embeddings + a decision-model judgement) when a job is phrased in words
the code never uses. See [What it catches](#what-it-catches).

## Contents

- [Quick start](#quick-start)
- [The problem](#the-problem)
- [What it catches](#what-it-catches)
- [Deep reuse search](#deep-reuse-search)
- [Using it with Claude Code](#using-it-with-claude-code)
- [What a session looks like](#what-a-session-looks-like)
- [What's inside](#whats-inside)
- [How enforcement works](#how-enforcement-works)
- [Surface discovery: measurements](docs/SURFACE_DISCOVERY.md)
- [The component index](#the-component-index)
- [Tuning per repo](#tuning-per-repo-anti-slopconfigjson)
- [Baseline mode](#adopting-a-repo-with-legacy-debt-baseline-mode)
- [Upgrading](UPGRADING.md)
- [What counts as duplication](#what-counts-as-duplication--and-what-doesnt)
- [Proven on a real codebase](#proven-on-a-real-codebase)
- [Tests and self-enforcement](#tests-and-self-enforcement)
- [Security](#security)
- [FAQ](#faq)
- [Scope and limitations](#scope-requirements-and-limitations)
- [Framework presets](#framework-presets-experimental-mechanism)
- [Contributing](#contributing)

## Quick start

One command — installs skills, the `/audit-ui` command, gate scripts, the CI
workflow, and (with `--hooks`) the git gates into the current directory:

```sh
npx opencode-anti-slop --hooks
```

For Claude Code, or for both agents in one repo:

```sh
npx opencode-anti-slop --hooks --target claude   # or: --target both
```

See [Using it with Claude Code](#using-it-with-claude-code).

> **npm >= 11 and installing from GitHub instead of npm?** Use
> `npx --allow-git=all github:hyperbolictonic/opencode-anti-slop --hooks`.
> The `--allow-git=all` flag is npm's gate for git-hosted packages; older npm
> runs without it. An explicit target dir can be passed as the first argument.
>
> **Upgrading:** re-running the same command on a repo that already has
> `scripts/anti-slop/kit-version.json` compares the kit-owned files — scripts,
> skills, commands, agents and the CI template — **one file at a time**, using
> hashes recorded in `scripts/anti-slop/kit-files.json`. An unedited file is
> replaced; a file you edited is kept and the new version is written beside it as
> `<file>.kit-new`; a file you deleted comes back. `AGENTS.md`, `opencode.json`
> and `anti-slop.config.json` are still left alone. Re-running with the same
> version reports nothing and changes nothing.
>
> `--force` restores the old clobber-everything behaviour, `--keep-local` keeps
> edits without writing `.kit-new` copies, and `--dry-run` reports the plan and
> writes nothing.
>
> **Your first upgrade from 0.6.x has no hashes to compare**, so that one still
> replaces kit-owned files as before — but it copies what it replaces to
> `.anti-slop/pre-upgrade/` and says so. From then on edits are preserved.
>
> **Always-on prose:** `--context lean` stops registering the component digest as
> an instruction (it is read on demand) and writes it compactly. It changes no
> gate. The mode is recorded in `kit-version.json`, so a plain reinstall keeps
> it; `--context standard` restores the verbose set.

Manual equivalent (clone first, no npm involvement):

```sh
git clone https://github.com/hyperbolictonic/opencode-anti-slop.git
node opencode-anti-slop/install.mjs path/to/your-project
node scripts/anti-slop/generate-component-index.mjs   # in your project
```

Requires Node >= 18 and git. No npm dependencies — the kit installs clean into
any project. It writes `opencode.json` (creating it, or merging the entry into
an existing config) so `docs/COMPONENT_INDEX.md` is loaded into every session —
the inventory is only a reuse mechanism if the agent starts with it. It prints
the steps that cannot be safely automated: an `AGENTS.md` snippet,
`package.json` scripts, and the ESLint hooks plugin.

Skills are auto-discovered by OpenCode from `.opencode/skills/` in the target
repo — no registration needed. They are advertised to the model by their
`description` and load on demand via the `skill` tool. The `/audit-ui` command
arrives with the kit and produces a prioritized refactor plan from the same
deterministic checks.

The installer asks two questions at a terminal: whether to add the read-only
reviewer (default yes) and whether to add an **on-call expensive reviewer** for
one-off release or security reviews (default no). Answer them with
`--review-model`, `--no-reviewer`, `--goat-reviewer <provider/model>` and
`--no-goat-reviewer`; CI and piped runs never prompt. After installing, load the
`anti-slop-setup` skill: it walks the arming checklist — which gates will be
inert here, one proven semantic call, generated artifacts under `gates.extra`,
CI parity, and a canary per gate — and ends with
`node scripts/anti-slop/upgrade-check.mjs --doctor`.

## Documentation

| Doc | What it is |
|---|---|
| [UPGRADING.md](UPGRADING.md) | Per-release notes and the manual steps an installer cannot do — read the section for the version you are moving to |
| [presets/README.md](presets/README.md) | **Preset author guide** — manifest reference, preset-local skills, per-gate language applicability, the experimental→stable promotion bar |
| [CONTRIBUTING.md](CONTRIBUTING.md) | PR flow, the preset PR checklist, review criteria |
| [docs/COMPONENT_INDEX.md](docs/COMPONENT_INDEX.md) | The kit's **own generated component index** — a live example of the artifact your repo will get |
| [docs/CONTEXT.md](docs/CONTEXT.md) | What the kit costs in always-on context, measured; regenerate with `npm run context:write` |
| [docs/UI-REVIEW.md](docs/UI-REVIEW.md) | The judgement rules behind the UI gate, and the pinned upstream (Vercel Web Interface Guidelines, MIT) |
| [docs/SURFACE_DISCOVERY.md](docs/SURFACE_DISCOVERY.md) | Measurements behind `--candidates` / `--classify`: what found surfaces, what did not, and why |
| [anti-slop.schema.json](anti-slop.schema.json) | JSON schema for `anti-slop.config.json` — point `$schema` at it for editor autocomplete |
| [.opencode/skills/](.opencode/skills/) | Each skill's full rules live in its `SKILL.md` — the tree below only summarizes |
| [AGENTS.md](AGENTS.md) | Conventions for working on the kit itself |
| [SECURITY.md](SECURITY.md) | Private reporting, and what counts as a vulnerability here (including prompt injection) |

## The problem

AI agents write code that works and rots: the same layout rebuilt per page, the
same helper rewritten in three files, `useEffect` doing derived-state work,
one 400-line file doing six jobs. Prompts like "keep it DRY" drift within a
session and vanish between sessions. What does not drift is a script that exits
non-zero — so this kit pairs model-level skills with deterministic gates:

- the **agent** is instructed (skills) to check before building;
- the **inventory** (`docs/COMPONENT_INDEX.md`, generated) tells it what exists;
- the **gates** (scripts) catch whatever slips through;
- the **hooks** (git) make violations fail loudly at commit and push.

## What it catches

| Slop pattern | Caught by |
|---|---|
| Rewritten layouts instead of reused components | `reuse-before-create` + `layout-composition` skills |
| Duplicated components, hooks, utils, server actions | duplicate gate (token-based clone detection) |
| Re-spelled layout skeletons / design-system chrome in `className` | class-literal gate (normalised literal counting) |
| Misused `useEffect`, premature `useMemo`/`useCallback`, Context abuse | `react-state-and-effects` skill |
| Fresh identities at React boundaries and list churn: fresh store selectors, inline Provider values, inline props on `memo` children, unstable effect deps, derived collection chains, heavy non-memo `.map()` rows, derived allocations inside `.map()` callbacks | React churn gate (warn-first candidates; promote a rule and baseline to enforce) |
| Monolithic files, god classes, oversized functions | modularity gate (size budgets) |
| Splits that redistribute slop under new file names | `deslopping` skill: band map + redistribution test |
| Undocumented shared exports, stale component inventory | docs gate + index generator |
| Two user-facing entry points for one job (a second "new chat" beside "new session") | surface gate (one capability, one surface) |
| A dialog built outside the shared shell, or a second confirm prompt | chrome contract (`@chrome` + `chrome.roles`) |
| Accessibility and interaction defects: `outline-none` with no focus ring, `transition-all`, icon-only buttons with no name, clickable divs, missing `alt`, disabled zoom, `toLocale*` with no locale | UI gate (14 source-decidable rules, armed in the starter config) |
| Mojibake, BOMs and encoding damage that is still valid UTF-8 | encoding gate |
| Broken relative links and anchors in docs | docs-links gate |
| Accepted debt creeping back into the baseline | baseline-growth gate (fails when the committed baseline grew) |
| Reinventing an existing helper, surface or installed library | `find-reuse` (lexical registry; `--deep` adds embeddings + judgement) |
| Features that require edits across unrelated modules | `feature-architecture` skill (change budget) |
| Load-bearing domain rules buried in UI components | `abstraction-review` skill (post-refactor) |

A blocked commit looks like this:

```text
[anti-slop] modularity check on staged files...
src/lib/monolith.ts (612 lines):
  [file] line 1: 612 lines (> 500)
  [function] line 16: 93 lines (> 80)
  [class] line 1: class ReportOrchestrator: 12 methods (> 10)

[x] Modularity check FAILED.
    Fix: split by responsibility (see the modular-architecture skill) — transport/service/domain/data,
    smaller functions, smaller public surfaces. Do NOT compress code, raise budgets, or disable the check.
```

Every failure message names the fix and the skill that owns it. Gate thresholds
are per-repo tunable; weakening the check to pass it is the one forbidden fix.

## Deep reuse search

The reuse flow above starts with `find-reuse`, and its default ranking is lexical:
an entry is found when the job shares its words. That fails when you phrase the
job differently — "change where downloaded media is saved" against a summary that
says "settings tab: media". `--deep` unions lexical and embedding candidates,
then has a decision model judge them:

```sh
node scripts/anti-slop/find-reuse.mjs --deep "move a session into a project"
```

Several jobs in one turn, and a cheap browse, so the common questions stop
costing a turn each:

```sh
node scripts/anti-slop/find-reuse.mjs --preflight "export a PDF"   # free first; a model only if ambiguous
node scripts/anti-slop/find-reuse.mjs "settings pane" --also "keyboard shortcuts" --also "export a report"
node scripts/anti-slop/find-reuse.mjs --list --brief    # modules and counts, no summaries
```

`--also` reuses one registry build and prints one table per job (`--json` returns
an array). `--list --brief` answers "is there anything close?" for roughly a
twentieth of the full dump; drop `--brief` when you need the summaries.

Measured on 48 independently phrased jobs across two repos (precision@3):

| Mode | precision@3 |
|---|---|
| lexical (default, free, offline) | 25% |
| `--semantic` (model judges lexical candidates) | 44% |
| embeddings alone (summary + source excerpt) | 54% |
| `--deep` (union + judgement) | **71%** |

It costs one embedding pass per registry state — about 0.1–0.3¢ at
`qwen3-embedding-8b` ($0.01/1M) — plus one decision call per query. The corpus is
cached under `.anti-slop/embeddings`, keyed by the entry text, the model list and
the endpoint, so documentation edits re-embed and nothing else does.

Embeddings are opt-in, and you can use a provider you already have. The installer
asks at a terminal, an agent can ask through the `anti-slop-setup` skill, or run it
yourself:

```sh
node scripts/anti-slop/setup-embeddings.mjs                  # what this machine has
node scripts/anti-slop/setup-embeddings.mjs --use openrouter # save a choice
node scripts/anti-slop/setup-embeddings.mjs --test           # one real call
```

| Provider | Model | Needs |
|---|---|---|
| `opencode-go` | `qwen3-embedding-8b` | OpenCode sign-in or `OPENCODE_API_KEY` |
| `openrouter` | `qwen/qwen3-embedding-8b` | `OPENROUTER_API_KEY` |
| `voyage` | `voyage-code-4` | `VOYAGE_API_KEY` |
| `ollama` | EmbeddingGemma 2, or what you have | `ollama pull embeddinggemma-2:270m`; free and local |
| `lmstudio` | EmbeddingGemma 2, or what you have | its server running; free and local |

A detected key is never taken as consent: nothing is used until someone picks it.
The choice is saved in `anti-slop.local.json` (gitignored), so teammates can differ.
The precision figures above were measured on OpenCode Go only.

**If you are signed in to OpenCode, you do not need a
key**: the client reads the existing session (`opencode auth export`) and calls
the default OpenCode Go endpoint. A key is only for CI, another machine, a
different endpoint, or `useSession: false`. Auth order: injected key (tests),
`apiKey` in the gitignored local file, `apiKeyEnv`, then the session.

**OpenCode credentials go to OpenCode only.** The session and `OPENCODE_API_KEY`
are fallbacks for `https://opencode.ai` endpoints. Any other endpoint gets the key
you name for it in `apiKeyEnv` or `apiKey`, or the request is not made.

```jsonc
"reuse": {
  "embedding": {
    "enabled": true,                       // false by default: lexical only
    "models": ["qwen3-embedding-8b"],      // tried in order, falls through on failure
    "endpoint": "https://…/v1/embeddings", // any OpenAI-compatible endpoint, local included
    "apiKeyEnv": "MY_PROVIDER_KEY",        // that endpoint's own key; OpenCode needs none
    "useSession": true,                    // default; OpenCode endpoints only
    "dim": 1536,
    "prompts": true                        // label queries and documents; on by default for Gemma only
  }
}
```

`--deep` needs `enabled: true`; without it (or without a credential, or when every
model fails) it prints one `[warn]` line and answers lexically. A disabled config
makes no network call at all. Without a decision model it falls back to lexical +
usage ordering. The default path never calls anything.

Details: `UPGRADING.md` §13.

### Who makes the final decision

By default the OpenCode JEV models judge the shortlist. Without OpenCode, Claude
Haiku 5.5 can do it, on whatever you already have:

```sh
node scripts/anti-slop/setup-decision.mjs                   # who can judge on this machine
node scripts/anti-slop/setup-decision.mjs --use claude-code # save a choice
node scripts/anti-slop/setup-decision.mjs --test            # one real decision
```

| Provider | Needs |
|---|---|
| `opencode` (default) | OpenCode sign-in or `OPENCODE_API_KEY` |
| `claude-code` | Claude Code installed and signed in; no key |
| `anthropic` | `ANTHROPIC_API_KEY` |
| `openrouter` | `OPENROUTER_API_KEY` |

- **Claude gives a verdict, not a percentage.** `reuse` needs Claude to be certain
  and to quote a line that is really in that component; otherwise it is
  `ambiguous`. A component that was not on the shortlist is rejected.
- **Claude sees code.** Up to 28 lines per candidate go to the provider you pick.
  JEV gets names and summaries only.
- **`claude-code` runs with no tools**, outside your project, so its hooks and
  `CLAUDE.md` do not load. If `ANTHROPIC_API_KEY` is set, Claude Code bills that
  key instead of your sign-in.
- **The precision figures above are for JEV.** On 46 labelled jobs in one repo,
  with the same shortlists (one pass each, top pick only):

| | JEV 1.13 free | Claude Haiku 5.5 |
|---|---|---|
| right entry chosen (33 possible) | 19 | 25 |
| said `reuse`: right / wrong | 7 / 4 | 20 / 5 |
| median time per decision | 0.6s | 3.7s, through Claude Code |

That is a good sign for Haiku, not proof. To compare them on your own jobs:

```sh
node scripts/anti-slop/eval-reuse.mjs --suite eval-suite.json --k 1 --semantic-union --decisions opencode,claude-code
```

Use `--k 1` for this: Claude names one match and does not rank the rest.

### When the search uses the wrong words

The judge can only pick from the shortlist. In that comparison 13 of the 46 right
answers never reached it, which can happen when the job and the code use different
words. Search with other wordings of the same job too:

```sh
node scripts/anti-slop/find-reuse.mjs "hide the window but keep running" --as "close to tray" --as "background mode"
node scripts/anti-slop/find-reuse.mjs "hide the window but keep running" --deep --reword
```

- `--as` is free, and repeatable. The kit's skills tell the agent to use it.
- `--reword` asks Claude Haiku for up to three wordings, once per job. It needs
  one of the Claude providers above, and is off unless you pass it.
- Both only add candidates, ten at most, and the job as you wrote it is still what
  gets judged.

`--reword` on the same 46 jobs (one pass, scored on the top of the list, so not
comparable with the table above):

| | as written | reworded |
|---|---|---|
| a right answer was on the shortlist | 33 | 38 |
| JEV 1.13 free put it first | 22 | 24 |
| Claude Haiku 5.5 put it first | 26 | 28 |

The shortlist gain is clear. The gain in final picks is small: JEV gained five jobs
and lost three, Haiku gained four and lost two, so another run could differ. `--as`
wordings from an agent have not been measured. To try your own jobs, add `--reword`
to the `eval-reuse.mjs` command above.

## Using it with Claude Code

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

## Proven on a real codebase

The kit's first adoption was a production **Next.js 16 + Payload 3
care-records system** (~90 source files, SQLite, 78 integration tests).
Measured results at the shipped thresholds:

| Metric | Before | After |
|---|---|---|
| Logic-level duplication (min-tokens 50) | 17.4% | **0.0%** |
| Undocumented shared exports | 89 | **0** |
| Oversized page components (one was a 257-line function) | 4 | **0** |

The gates also drove real refactors, not just deletions: tag-in/tag-out
server actions merged into one access-checked path, a load-bearing DBS
evidence rule moved out of a UI component into `src/lib/`, five page
preambles collapsed into one `getClientPageContext()` — and the
kit's own agent found a bug in the kit itself (a regex attaching the wrong
JSDoc to every export). Everything above was verified by the project's
78 integration tests plus e2e.

## FAQ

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
[baseline mode](#adopting-a-repo-with-legacy-debt-baseline-mode) is for:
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
[presets/README.md](presets/README.md) for what a language preset can and
cannot claim.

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
  pinned commit `434b7f9`) live in [docs/UI-REVIEW.md](docs/UI-REVIEW.md).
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
  See [docs/UI-REVIEW.md](docs/UI-REVIEW.md).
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
  [docs/SURFACE_DISCOVERY.md](docs/SURFACE_DISCOVERY.md). `reportPath`: where `--write` puts the generated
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

## Security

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
- Vulnerabilities and injection attempts go through [SECURITY.md](SECURITY.md),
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

## Framework presets (experimental mechanism)

Presets adapt the kit to other frameworks and stacks. A preset lives in
`presets/<name>/manifest.json` and is pure data: which skills to install, the
scanned file extensions, and a starter config. The installer selects one:

```sh
npx github:hyperbolictonic/opencode-anti-slop --for <preset>
```

- `default` is the original React/Node kit — everything above.
- New presets are added as a directory + manifest; no forks, no branches, no
  separate packages.
- **You are not starting from zero**: the kit's own skills double as worked
  examples of the format, and framework-agnostic skills
  (`reuse-before-create`, `modular-architecture`, `deslopping`,
  `abstraction-review`, `verify-clean-code`) can be selected as-is - your preset
  only adds the framework-specific vocabulary. See
  [presets/README.md](presets/README.md).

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
[presets/README.md](presets/README.md) for the author guide, the manifest
reference, per-gate language applicability, and the experimental→stable
promotion bar.

## Contributing

Bug reports, PRs, and framework presets are welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md). Preset PRs are validated automatically by
CI (manifest shape, skill existence, inert-gate disclosure) and land as
`experimental` by design; promotion to `stable` is a later PR showing the
preset survived a real project.

## Reusable vs. project-specific

The skills are project-agnostic: they direct the agent to discover each repo's
own structure (`package.json`, source tree, `docs/COMPONENT_INDEX.md`) at
runtime. Tuning per project happens in the target repo's `anti-slop.config.json`
and its own `AGENTS.md` — not by editing these skills.

## License

[MIT](LICENSE)
