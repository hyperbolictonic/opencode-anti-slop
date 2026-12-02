# Context budget

How many tokens the kit costs **before the first user message**, measured rather
than estimated by eye.

```sh
npm run context              # table
node scripts/anti-slop/measure-context.mjs --json   # machine form
node scripts/anti-slop/measure-context.mjs --max-tokens 3000   # CI budget check
```

What counts: instruction files the harness loads (`opencode.json` `instructions`
plus auto-discovered `AGENTS.md`), and the **name + description** of every skill,
command and agent. What does not count: skill/command/agent bodies — they load
only when invoked, which is the point of the format. Gate output is not counted
either; it is runtime cost, not always-on cost.

Tokens are `chars / 4`, within roughly 10–15% of a real tokenizer for prose. The
number is for comparing versions of the kit, not for billing.

## Baseline — 0.6.2

```
instructions  2916 tok  (2)     AGENTS.md 2071, docs/COMPONENT_INDEX.digest.md 845
skills         801 tok  (10)
commands       244 tok  (6)
agents          93 tok  (2)
total         4054 tok
```

For an installed repo the figure is lower, because the protocol block replaces
this repo's `AGENTS.md` (~295 vs ~2071). Re-measure there rather than reusing
these numbers.

## Why this file exists

The roadmap in issue #45 proposes an opt-in `lean` mode. That only makes sense
with a number attached: every phase must move `total` without moving any gate's
exit code. Re-run `npm run context` before and after each phase and put both
numbers in the PR.

Reference points measured on the same machine, for context:

| Call | ≈ tokens |
|---|---|
| `find-reuse "<job>"` | 628 |
| `find-reuse --unused` | 786 |
| `find-reuse --list` | 10,921 |
| `npm run gates` | 997 |
