# Surface discovery: what was measured

The surface gate needs one thing from a repo: the set of user-facing entry points,
each with a capability. For JSX that is a naming convention. For a `.ts`/HTML
renderer it is semantic, so discovery is a separate, advisory problem: propose
where to look, then a human tags.

This note records what was tried, what the numbers are, and what was rejected.

## Baseline

`check-surfaces.mjs --candidates` before this work, on
[hypagon](https://github.com/hyperbolictonic/hypagon) at `4dbfd4a`
(437 `.ts` files, zero `.tsx`/`.jsx`, 31 labelled surfaces):

| | candidates | real surfaces found | precision | recall |
|---|---|---|---|---|
| name/markup heuristic only | 14 files | 2 | 14% | 2 / 31 |

The signal was "writes UI", not "is an entry point". `renderTabs`, `appendTelemetry`
and `hideUrlSuggestions` genuinely build DOM but are widgets inside the deck
window, and a real surface (the note drawer) had no export at all — it opens via
`window.__hbCollabOpenNoteDrawer = function` inside a template literal.

## What shipped

Five signals, each with a different cost:

| Signal | Confidence | What it reads |
|---|---|---|
| `markup` | high | a layout element in a string/template, `innerHTML`, `insertAdjacentHTML` |
| `injected` | high | `window.<name> = function` inside a page script |
| `bootstrap` | high | `init*`/`boot*`/`mount*` export in a UI-reachable file |
| `dialog` | high | `<dialog>`, `role="dialog"`, `aria-modal="true"` in HTML |
| `name` | low | a UI-ish export name in a non-JSX file (a guess, printed last) |

Plus a reachability tier from the import graph (`ui` / `system` / `unreached`),
computed from HTML entries, package entries and entry-named files. The tier is a
prior, not a filter.

Result without a model:

| | candidates | real surfaces found | precision | recall | runtime |
|---|---|---|---|---|---|
| five signals + reach | 50 rows / 37 files | 31 | 83.8% | 100% | 2.4s |

The six false positives are all services that parse or snapshot HTML
(`CitationFetcher`, `CrawlOrchestrator`, `DetachedViewController`, `HumanHandoff`,
`RenderedSnapshotEngine`, `spawnPrerenderView`). The `wire*` helpers were removed
from the `bootstrap` rule for the same reason: they connect another surface's
controls.

## The model pass, and why it is narrow

Two experiments, both with `opencode/deepseek-v4.1-flash-free`, scored against the
same labels.

**Broad: classify every candidate from a 10-line excerpt.** 100% precision, 36%
recall. It missed most `init*` screens because an `initHud()` head shows no UI. A
model asked to decide from a thin excerpt is confidently wrong in the expensive
direction: it drops surfaces.

**Narrow: classify only the 8 system-reachable rows, 40-line excerpts.** Kept the
injected banner, dropped all six services. That is the shippable shape — a filter
for rows outside the UI import graph, not a replacement finder.

Every row also returns `job`: the user job in plain words (`approve a hand-off
from a remote page`), never a dotted slug. The quote is verified against the
excerpt; a row without a verbatim quote is rejected. Only `unclear` rows are
escalated to the next model — a `yes`/`no` is final. The chain is free models,
the paid fallback, then the session model (`CLASSIFY_MODELS`), and it is
configurable through `reuse.guruModels`.

Sampling: `opencode run` exposes no temperature or seed flag, so the CLI path
pins determinism with the model choice, a fixed prompt and the on-disk cache.
The direct decision endpoint sets `temperature: 0` on the request, which is
asserted in the tests for both the classify and grouping bodies.

| | files | true positive | false positive | precision | recall | runtime |
|---|---|---|---|---|---|---|
| deterministic | 37 | 31 | 6 | 83.8% | 100% | 2.4s |
| + `--classify` | 32 | 31 | 1 | 96.9% | 100% | 14.9s (2.5s cached) |

A fresh run after clearing the cache: 100% recall, 96.9% precision, the single
false positive being `main/research/handoff.ts` — a service that *triggers* the
hand-off banner but draws nothing, so "yes" is arguable. An earlier run scored
100% precision; the cache pins whichever answer arrived first. The deterministic
pass is stable; the model pass is not, which is why it is opt-in and advisory.

On that fresh run both free models returned no output (rate limit after repeated
use), so the chain fell through to the paid `claude-haiku-5-5` and the note says
so: `(paid fallback used) [fell through: …]`. Set `reuse.guruModels` to drop the
paid entry if a run must stay free.

## Grouping (`--same-job`)

Discovery lists files; the gate wants capabilities. `--same-job` runs the
**decision model** over the `job` strings: each candidate asks "which of the
screens already seen is the same one?" — tabs and panels of one dialog count, two
separate panels do not. A match joins that group; no match starts a new one. The
candidate's file path travels with its job, because a shared directory is real
evidence that two modules belong to one window.

The question is about the *screen*, not the job. Asking "same job?" split the
settings dialog into three pairs, because its tabs genuinely serve different jobs
(media, credentials, remote). Asking "same screen?" merged them.

Measured on the labelled set (4 proposals, 3 reviewed groups):

| | result |
|---|---|
| exact groups | 1 of 3 — collaboration, all 4 fragments |
| partial | 2 — settings 12 of 13 files, deck 9 of 10 |
| stray | 1 (the two hand-off modules proposed as one) |
| runtime | ~18s for 31 decisions; cached afterwards |

So the decision pass gets the *shape* right and some boundaries wrong: it pulls
`settings-modal.ts` into the deck group because of its path, leaves the wrapper
tabs as a separate screen, and drops `nav-bar.ts` from the deck. A chat model
clustering the same files scored 2 of 3 exact in one run, but it is not the
specified mechanism and it varies; the decision pass is what ships, with the
numbers above rather than a claim.

The advice matters as much as the grouping: a group is folded into **one**
`@surface` plus `@primitive` for the rest. Tagging every member with the same
capability would collide, and the gate would (correctly) fail.

Label provenance: the deck group was added after the first proposal exposed the
nine chrome files as one window, and the maintainer confirmed that judgement
(one surface built of many components). The fixture records that in the group's
`provenance` field so the sequence is visible.

## Screen map (`--same-job`, 0.5)

The map reads element ids (`id="…"`, `el.id = '…'`, `data-*`) from HTML and
template literals, the ids modules look up (`getElementById`, `querySelector`,
`[data-*]`), clusters them by longest common prefix, and applies four rules in
order:

1. **dom** — a producer, or 3+ references in one family (EXTRACTED/INFERRED).
2. **imports** — a module importing 2+ members of a family owns it.
3. **document** — a module referencing an id declared in an HTML file.
4. **model** — whatever has no DOM footprint.

Measured on the labels, with the map first and the model only for leftovers:

| | result |
|---|---|
| exact groups | 2 of 3 — collaboration 4/4, settings 13/13 |
| partial | 1 — deck 8 of 9 (`recording-panel` is in settings) |
| runtime | ~3s cached, ~13s fresh (vs ~105s model-only) |

Two rules did the work: a singleton family no longer counts as "claimed" (so
chrome falls through to its document instead of vanishing), and a module whose
own doc line names a family joins it (`research-panel` and `tools-panel` have no
DOM refs at all). The remaining miss is a label question, not a rule gap:
`recording-panel.ts` references 13 `settings-*` ids and 4 `record-*` ids, its doc
says "the settings form", and the settings modal imports it — the map puts it in
settings, while the label keeps it in the deck because it also wires the REC
button. Confirmed with the maintainer that the deck is one surface of many
components, so the label stands and the map reports 2 of 3.

Per the 0.5 kill criterion the map ships as an **extra signal** with the rule
printed per group, not as a claim of 3/3. The next rule that would move it is
dual membership for a module that genuinely spans two screens (deck chrome *and*
a settings tab), which needs a stated rule for when a second membership is
justified — not a blanket one.

## Rejected

- **Broad model classification.** Measured at 36% recall (above). Cost and latency
  are not the problem; the excerpt is.
- **A decision model (JEV) for discovery.** Input is code, and a text classifier
  without code grounding produces confident nonsense on `innerHTML` versus a data
  transform. Its right job is the grouping question over `job` strings ("same
  screen?"), which is what `--same-job` does.
- **Auto-tagging from any signal.** The gate keeps requiring explicit
  `@surface`/`@primitive` tags. Discovery never fails a build.
- **A runtime dependency.** The kit is zero-dependency Node; the model path is
  optional and degrades to the heuristic list with a note.
- **Any paid service.** Discovery runs on free models (`deepseek-v4.1-flash-free`,
  `glm-5.3-flash-free`). A paid model is opt-in via `reuse.guruModels`; nothing
  here requires a subscription or a hosted index.

## Related: Graphify

[Graphify](https://github.com/Graphify-Labs/graphify) builds a queryable knowledge
graph from a repo with local tree-sitter parsing (no LLM for code), then exposes
`query` / `path` / `explain` and an MCP server. Every edge is tagged `EXTRACTED`
(explicit in the source) or `INFERRED` (resolved).

What it would give this problem:

- **Reachability with call edges**, not just imports. `surface-reach.mjs` follows
  relative imports; a graph with `calls` edges answers "is this export invoked by
  the bootstrap?" which is closer to the entry-point question.
- **Communities (Leiden)** as a candidate grouping: "these four files are one
  subsystem". That is the `--same-job` shape, currently unsolved.
- **`affected` / reverse traversal** to answer "what breaks if this surface
  changes", which the review layer does not cover.

Why it is not wired in now:

- It is Python 3.11+ (`uv tool install graphifyy`), while the kit installs into
  Node repos as zero-dependency ESM. A Python tool cannot be a gate dependency.
- **No paid service.** Only the local, open-source CLI would ever be relevant; the
  hosted Graphify app and its API are out of scope. The same rule as the model
  chain: free models only by default, and paid ones are opt-in in config.
- The graph is a snapshot with its own output directory and rebuild cadence; the
  candidate finder reads files directly and runs in 2.4s.
- The measured deterministic + narrow-model pipeline already reaches 100% recall
  and 100% precision on the labelled set. A graph would need to beat that on
  *grouping*, where there is currently no label set at all.

If it is revisited, the honest seam is an adapter: read `graph.json` when present
(`--graph <file>`), use its call edges for reachability and its communities as
grouping proposals, and keep the current pipeline as the fallback. It must stay
optional, and any claim would need a labelled grouping set first — the same bar as
the numbers above.

## Reproduce

```sh
# Clone the labelled repo at the pinned commit
git clone https://github.com/hyperbolictonic/hypagon /tmp/hypagon
git -C /tmp/hypagon checkout 4dbfd4a

# Heuristic only
node scripts/anti-slop/eval-surfaces.mjs --repo /tmp/hypagon

# With the narrow model filter (first run costs one call; then cached)
node scripts/anti-slop/eval-surfaces.mjs --repo /tmp/hypagon --classify
```

Labels live in `scripts/anti-slop/fixtures/hypagon-surfaces.json`: 31 surfaces and
10 known non-surfaces, each with a reason. Add files to `nonSurfaces` when a false
positive is confirmed, so the next run is a regression test.
