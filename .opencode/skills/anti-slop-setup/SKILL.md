---
name: Anti-slop setup
description: Install and arm the anti-slop kit in a repo - detect the stack, choose embedding and decision providers with the user, gate generated artifacts, wire CI, and canary every gate before trusting a green run. Load after installing the kit and before treating "all gates passed" as coverage.
---

# Anti-slop setup

An installed kit is not an armed kit. Every gate exits 0 on the day it is
installed, including the ones that scanned nothing. Work through this list once;
the end state is evidence, not a checklist.

## 1. Detect the stack, and name the inert gates

The component gates are JSX-only (`class-literals`, `surfaces`, `affordances`,
`react-churn`); `chrome` needs a contract and `baseline-growth` needs a baseline.
On a backend or vanilla-HTML repo they cannot fail. Say so before enabling
them - a gate that scans nothing is not coverage, and removing it hides that
later.

- Point `uiGuidelines.src` and `reactChurn.src` at the real UI directory, not
  the default `src`.
- `react-churn` ships all seven rules at `warn` (advisory candidates, not a
  mandate to `useMemo` everything). Leave them at `warn` to read candidates,
  promote the ones that apply to `error`, then baseline those; baseline only
  records `error` findings, so running `--update-baseline` while every rule is
  `warn` snapshots nothing.
- Leave inert gates enabled: they cost milliseconds and arm themselves the day
  a `.tsx` appears.
- The starter config ships the thirteen defect-shaped UI rules at `error` and
  `ui.class-list-bulk` at `warn`. That means a repo with pre-existing findings
  is red on the first run - that is the point, not a bug. Turn off what does not
  apply here (`off`, never `warn`: `off` is honest, `warn` is noise the adopter
  learns to skim), then baseline the rest:

```sh
node scripts/anti-slop/check-ui-guidelines.mjs --update-baseline --dry-run
node scripts/anti-slop/check-ui-guidelines.mjs --update-baseline
```

## 2. Choose an embedding provider with the user

Word matching is free and always on. Embeddings also find a match described in
other words, and most people already have a provider. Ask; never choose for them.

1. See what this machine has. Nothing leaves it, and no key is printed:

   ```sh
   node scripts/anti-slop/setup-embeddings.mjs --json
   ```

2. Ask **one** question, as a multiple-choice prompt where the harness has one
   (`AskUserQuestion` in Claude Code). Offer only rows with `available: true`,
   plus "no embeddings". Say which are `paid`, and that code excerpts go to a
   hosted provider while a local one keeps them here. If nothing is available,
   say so, mention the local model named in `found`, and move on.
3. Apply the answer, then prove it with one real call:

   ```sh
   node scripts/anti-slop/setup-embeddings.mjs --use <id>
   node scripts/anti-slop/setup-embeddings.mjs --test
   ```

- The choice is saved in `anti-slop.local.json` (gitignored): it is this
  person's provider, not the repo's. Use `--shared` only when the team agreed.
- **Signed in to OpenCode means no key is needed.** Never ask for a key in chat.
  If one is missing, name the environment variable and let the user set it.
- The command you use to run `find-reuse` must pass `--semantic` (via the
  `reuse` script or directly), or the embedding index is built and never used.

Then the same for **who judges the shortlist**. If OpenCode is signed in, the
default already works. If not, Claude Haiku can judge:

```sh
node scripts/anti-slop/setup-decision.mjs --json
node scripts/anti-slop/setup-decision.mjs --use <id>
node scripts/anti-slop/setup-decision.mjs --test
```

Ask with the same rules, and repeat each row's `cost`: `claude-code` uses the
person's sign-in unless `ANTHROPIC_API_KEY` is set. Say that Claude is sent code
excerpts of the candidates.

Prove the whole path, decision model included:

```sh
node scripts/anti-slop/find-reuse.mjs --preflight --json "<a job in user terms>"
# tier: lexical means no model ran; embeddings+decision means the paid path works
```

## 3. Gate the artifacts the kit cannot know about

A generated index or compiled stylesheet drifts silently. Add a repo-owned gate
under `gates.extra` that regenerates and compares, with `--check` where the tool
supports it. Do not fork a kit gate into the repo to add a check; `gates.extra`
survives upgrades.

## 4. Wire CI to match the hooks

The generated gate workflow installs no dependencies, by design. A
dependency-backed extra prints `[skip]` there, and a skip is not a pass. Add a
repo-owned workflow that installs, then runs the extras, lint, typecheck and
tests.

## 5. Canary every gate

A gate you have not seen fail is not a gate. For each one: introduce the
violation, watch it fail, revert, and record the command. Never baseline, lower
a threshold or add an ignore to make the canary pass - that turns the gate off
while leaving it green.

## 6. Record the arming

Finish with the install-level audit and keep its output:

```sh
node scripts/anti-slop/upgrade-check.mjs --doctor
# expected: [ok] no install-level defect
```

The gate arming summary (`armed` / `inert` / `report-only` / `skipped` /
`unknown`) comes from `run-gates`; record it with the doctor output, and treat a
gate that reads `unknown` as unproven rather than green. `--strict` fails on a
defect; leave it advisory in a fresh clone where hooks and the session credential
are genuinely absent.

## Writing a repo-owned gate

Deterministic, offline, one failure per line, exit 1 on a finding. When the gate
declines to run, print a distinct `[skip]` line **and** exit 3 — the batch only
accepts the skip when it sees both, so a gate that already used exit 3 for a
failure keeps failing. That skip then **fails the batch** unless the gate is in
`gates.allowSkips`; decide it deliberately, never to get a green run. Report
`[arming] {"state":"inert","reason":"…"}` (or just `[inert] <reason>`, which the
batch still reads) when it scanned nothing; the summary counts those separately
from passes. Never depend on a service the gate cannot tolerate being absent.
Run it through `gates.extra`, never by editing a vendored kit script.
