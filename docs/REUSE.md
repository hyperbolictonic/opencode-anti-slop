# Reuse search

How `find-reuse` answers "does this already exist?", which providers it can use, and
what was measured. Start with the [overview](../.github/README.md).

- [Deep search](#deep-search)
- [Who makes the final decision](#who-makes-the-final-decision)
- [When the search uses the wrong words](#when-the-search-uses-the-wrong-words)

## Deep search

The default ranking is lexical, free and offline:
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

More detail: [UPGRADING.md](../UPGRADING.md), section 13.

## Who makes the final decision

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

## When the search uses the wrong words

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
