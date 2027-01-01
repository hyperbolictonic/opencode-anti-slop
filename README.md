<!-- npm shows this file. GitHub shows .github/README.md. Keep links absolute here, and the file well under npm's 64 KB limit. -->

# opencode-anti-slop

**Stop your AI coding agent from producing slop.**

Skills and deterministic checks that make [Claude Code](https://code.claude.com) and
[OpenCode](https://opencode.ai) reuse what your project already has, keep files small, and
stop copy-paste before it is committed. For React and Node projects. The checks scan any
JavaScript or TypeScript code.

- **Finds existing code first.** Describe a job in plain words and it searches your
  screens, exports and packages.
- **Blocks slop at commit, push and CI.** 13 checks, with no model and no network.
- **Explains the fix.** Every failure says what to change.
- **Works on old code.** Record today's debt once, then fail only on new problems.
- **Zero runtime dependencies.**

## Install

You need Node 18 or later and git. Run one of these in your project:

```sh
npx opencode-anti-slop --hooks --target claude     # Claude Code
npx opencode-anti-slop --hooks --target opencode   # OpenCode
npx opencode-anti-slop --hooks --target both       # both
```

Then tell your agent: `load anti-slop-setup and set this repo up`.

The kit is copied into your repo, so there is nothing to add to `package.json`.

## Use

```sh
node scripts/anti-slop/find-reuse.mjs --preflight "format a date"   # does this exist already?
node scripts/anti-slop/run-gates.mjs                                # run every check
node scripts/anti-slop/generate-component-index.mjs                 # refresh the code index
node scripts/anti-slop/upgrade-check.mjs --doctor                   # is the install healthy?
```

```text
preflight: reuse - formatDate at lib/dates.mjs:2 (lexical)
  why: a strong lexical match leads clearly
```

In your agent, use `/reuse`, `/review`, `/deslop` and `/audit-ui`. In Claude Code they are
`/anti-slop:reuse`, `/anti-slop:review` and so on.

## What it catches

| Check | Fails on |
|---|---|
| `modularity` | Files over 500 lines, functions over 80, classes over 10 methods |
| `duplicates` | Copy-pasted logic above 3% of lines |
| `imports` | Circular imports and broken layer rules |
| `docs` | Shared exports with no description |
| `surfaces`, `affordances` | Two screens, or two hand-built interactions, doing one job |
| `class-literals`, `chrome` | Repeated `className` strings, and dialogs outside your shared shell |
| `ui-guidelines` | 14 accessibility and interaction defects |
| `react-churn` | 7 causes of needless re-renders. Warns by default |
| `encoding`, `docs-links` | Garbled text and broken Markdown links |
| `baseline-growth` | Accepted debt creeping back up |

Each check exits `0` when it passes and `1` when it fails.

## Install options

| Option | Effect |
|---|---|
| `--target claude`, `opencode` or `both` | Which agent to set up |
| `--hooks` | Add the pre-commit and pre-push hooks |
| `--dry-run` | Show what would change and write nothing |
| `--keep-local` | On upgrade, keep your edits without writing `.kit-new` copies |
| `--force` | Overwrite existing files, including your edits to kit files |
| `--context lean` | Load less text into each session |
| `--no-reviewer` | Leave out the read-only reviewer |
| `--review-model <model>` | Choose the reviewer's model |
| `--embeddings <provider>` | Smarter reuse search: `opencode-go`, `openrouter`, `voyage`, `ollama`, `lmstudio` or `none` |
| `--decisions <provider>` | Who judges reuse matches: `opencode`, `claude-code`, `anthropic` or `openrouter` |

Piped and CI runs never prompt. To upgrade, run the command again with
`opencode-anti-slop@latest`. Kit files you edited are kept.

## Privacy

The checks, the hooks and a plain `find-reuse` search call no model. `--preflight` tries the
free word search first, then may ask a small model through your OpenCode sign-in or the
provider you chose. Embeddings are off until you choose a provider.

## Documentation

- [Overview](https://github.com/hyperbolictonic/opencode-anti-slop#readme)
- [Facts for AI agents](https://github.com/hyperbolictonic/opencode-anti-slop#for-ai-agents)
- [Configuration and baseline mode](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/docs/CONFIGURATION.md)
- [Reuse search and measurements](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/docs/REUSE.md)
- [Reference](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/docs/REFERENCE.md)
- [Upgrading](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/UPGRADING.md)
- [Report a problem](https://github.com/hyperbolictonic/opencode-anti-slop/issues)
- [Report a vulnerability privately](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/SECURITY.md)

Independent and third-party. Not affiliated with, endorsed by or supported by OpenCode or
Anthropic.

## License

[MIT](https://github.com/hyperbolictonic/opencode-anti-slop/blob/master/LICENSE)
