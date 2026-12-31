# Component Index

<!-- generated: run `node scripts/anti-slop/generate-component-index.mjs` to regenerate -->

Inventory of shared layouts, components, hooks, services, and utilities under `scripts/`. 72 files, 342 exports.

> Rule of use: before creating any new component, hook, or utility, check this file first (see the `reuse-before-create` skill). When you add a shared abstraction, rerun the generator and fill in the "When to use" column.

## Modules (342)

| File | Export | When to use |
|---|---|---|
| `anti-slop/add-reuse-labels.mjs` | `parseLabelBlocks` | Parse JOB/PRIMARY/ALSO blocks into rows; other lines and blocks are ignored. |
| `anti-slop/add-reuse-labels.mjs` | `resolveLabel` | Resolve one row's names to registry ids. `surface:x` stays; `path:Name` |
| `anti-slop/add-reuse-labels.mjs` | `mergeLabels` | Merge rows into a fixture, refusing duplicates and unresolved ids. The batch |
| `anti-slop/affordance-policy.mjs` | `vendoredUi` | True when a path lives in a vendored `ui/` directory (the primitive layer). |
| `anti-slop/affordance-policy.mjs` | `configuredPrimitiveImports` | Configured primitive import stems (e.g. `ui/select`) that implement select. |
| `anti-slop/affordance-policy.mjs` | `signaturesIn` | Signature kinds a file implements directly: source patterns plus imports of |
| `anti-slop/affordance-policy.mjs` | `newSignatures` | Kinds implemented now but not at the base revision, for the reuse trigger. |
| `anti-slop/affordance-policy.mjs` | `controlOwnerRules` | Configured `{ capability: ownerPath }` rules resolved to signature kinds. |
| `anti-slop/affordance-policy.mjs` | `validateControlOwners` | Loud warnings for malformed or unknown `affordances.controlOwners` entries. |
| `anti-slop/affordance-policy.mjs` | `untagged` | Untagged implementations minus allowlisted paths, vendored `ui/` primitives |
| `anti-slop/affordance-policy.mjs` | `ownerViolations` | Files implementing a control kind that disagree with its configured canonical owner. |
| `anti-slop/affordance-policy.mjs` | `SIGNATURES` | Interaction implementations worth owning once. Patterns match source, not |
| `anti-slop/arming.mjs` | `reportArming` | Print the one line the batch reads. `reason` is a short slug for an inert or |
| `anti-slop/arming.mjs` | `judgedArming` | The arming state of a gate that scanned and judged: `--report-only` is the one flag that stops it failing. |
| `anti-slop/arming.mjs` | `scanRootOrInert` | Absolute scan root for a gate; when it does not exist, reports inert with `message` and exits 0. |
| `anti-slop/arming.mjs` | `parseArming` | The last arming line in a gate's output, or null. Only the last one counts: |
| `anti-slop/arming.mjs` | `classifyGate` | Classify one finished gate. The arming line is authoritative; a gate that |
| `anti-slop/arming.mjs` | `armingSummary` | `12 gates: 8 armed, 4 inert (a, b), 0 report-only, 0 skipped, 0 unknown` |
| `anti-slop/arming.mjs` | `ARMING_STATES` | Every state a gate can report; check a parsed or printed state against it. |
| `anti-slop/baseline.mjs` | `loadBaseline` | Load a baseline snapshot; null when the file is absent, warn+null when unparsable. |
| `anti-slop/baseline.mjs` | `saveBaseline` | Write a baseline snapshot with sorted keys so diffs stay stable. Merges with |
| `anti-slop/baseline.mjs` | `compareCounts` | Compare per-file counts against a baseline { rel: count }. New = file unseen or count grew. |
| `anti-slop/baseline.mjs` | `compareKindCounts` | Compare per-file/per-kind counts against a baseline { rel: { kind: count } }. |
| `anti-slop/baseline.mjs` | `compareSets` | Compare an identity set (e.g. cycle keys) against a baseline array. |
| `anti-slop/baseline.mjs` | `baselineTotals` | Total units a baseline section records. A section is `{ files: {...}, ... }` |
| `anti-slop/baseline.mjs` | `baselineDelta` | Compare two committed baseline snapshots. This is the PR invariant the |
| `anti-slop/baseline.mjs` | `validateBaselineArgs` | Refuse a stray --dry-run: it reads as report mode and someone will script it. |
| `anti-slop/baseline.mjs` | `guardBaselinePath` | Refuse a non-default baseline target unless `--force`: a standalone snapshot |
| `anti-slop/baseline.mjs` | `baselineGate` | Shared ratchet flow for count-based gates (duplicates/docs/modularity). |
| `anti-slop/baseline.mjs` | `BASELINE_FILE` | Default baseline path: gates auto-ratchet when this file exists at the repo root. |
| `anti-slop/catalog-doc.mjs` | `sameCatalog` | Normalise line endings so a CRLF checkout is not "stale" (same rule as the index). |
| `anti-slop/catalog-doc.mjs` | `catalogRowCount` | Data rows in a rendered table: lines whose first cell is a backticked id. |
| `anti-slop/catalog-doc.mjs` | `checkCatalog` | Compare a committed catalog with freshly rendered text. Prints one verdict |
| `anti-slop/catalog-doc.mjs` | `guardEmptyWrite` | Refuse to replace a non-empty catalog with an empty table. Returns the exit |
| `anti-slop/check-affordances.mjs` | `extractAffordances` | Every `@affordance` declaration in one file, with its line. |
| `anti-slop/check-affordances.mjs` | `collectAffordances` | Every declared owner and every untagged implementation under `srcAbs`, plus |
| `anti-slop/check-affordances.mjs` | `findCollisions` | Capabilities declared by more than one file, with all the claimants. |
| `anti-slop/check-affordances.mjs` | `SIGNATURES` | Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. |
| `anti-slop/check-affordances.mjs` | `signaturesIn` | Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. |
| `anti-slop/check-affordances.mjs` | `newSignatures` | Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. |
| `anti-slop/check-affordances.mjs` | `untagged` | Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. |
| `anti-slop/check-affordances.mjs` | `ownerViolations` | Signatures and policy helpers live in affordance-policy.mjs; re-exported for the command API. |
| `anti-slop/check-chrome.mjs` | `parseChromeTag` | Read `@chrome <role>` or `@chrome custom(<reason>)` from a file. Returns |
| `anti-slop/check-chrome.mjs` | `chromeSeverity` | Severity for one rule; anything unrecognised keeps the rule's default. |
| `anti-slop/check-chrome.mjs` | `analyseChromeFile` | Check one file against the contract. `required` is decided by the caller |
| `anti-slop/check-chrome.mjs` | `CHROME_RULES` | Default severity per rule. Structure checking is opt-in because the marker |
| `anti-slop/check-class-literals.mjs` | `normaliseClassList` | Sort tokens so `a b` and `b a` are the same literal; drop interpolations. |
| `anti-slop/check-class-literals.mjs` | `extractClassLiterals` | Normalised className literals in one source: [{ value, line }]. |
| `anti-slop/check-docs-links.mjs` | `repoMarkdownFiles` | Repo-relative .md files, excluding tooling and generated noise. |
| `anti-slop/check-docs-links.mjs` | `githubSlug` | GitHub-style heading slug: lowercase, punctuation stripped (unicode-safe), |
| `anti-slop/check-docs-links.mjs` | `headingSlugs` | Slug set for every markdown heading in the source (fenced lines excluded). |
| `anti-slop/check-docs-links.mjs` | `extractLinks` | Markdown links in the source, with fenced blocks and inline code spans |
| `anti-slop/check-docs-links.mjs` | `checkMarkdown` | Check one markdown file. Returns a list of problems: |
| `anti-slop/check-encoding.mjs` | `isSuspectMojibake` | True when text carries the classic UTF-8-as-CP1252 mojibake signatures. |
| `anti-slop/check-encoding.mjs` | `hasCorruptionMarkers` | True when text carries corruption that is still valid UTF-8: control |
| `anti-slop/check-encoding.mjs` | `utf8ToCp1252String` | Simulate the PowerShell failure for tests: decode UTF-8 bytes as CP1252. |
| `anti-slop/check-encoding.mjs` | `repairDoubleEncodedUtf8` | Reverse UTF-8-as-CP1252 double encoding. Returns the repaired text, or |
| `anti-slop/check-encoding.mjs` | `hasUtf8Bom` | True when the decoded text starts with a UTF-8 BOM (U+FEFF). |
| `anti-slop/check-imports.mjs` | `loadAliases` | Path aliases the project itself declares, most specific first. Reads every |
| `anti-slop/check-imports.mjs` | `resolveSpecifier` | Resolve an import specifier to a file inside `root`; null for packages/misses. |
| `anti-slop/check-imports.mjs` | `buildImportGraph` | Build the internal import graph: relFile -> Set<relFile> (relative and aliased imports). |
| `anti-slop/check-imports.mjs` | `findCycles` | Find circular dependencies. Returns each cycle once, as a chain |
| `anti-slop/check-surfaces.mjs` | `collectSurfaces` | Surface records and catalog collection, re-exported so the gate stays the entry point. |
| `anti-slop/check-surfaces.mjs` | `extractSurfaces` | Surface records and catalog collection, re-exported so the gate stays the entry point. |
| `anti-slop/check-surfaces.mjs` | `jobTokens` | Surface ranking helpers, re-exported so the gate stays the entry point. |
| `anti-slop/check-surfaces.mjs` | `rankSurfaces` | Surface ranking helpers, re-exported so the gate stays the entry point. |
| `anti-slop/check-ui-guidelines.mjs` | `detect` | Every finding in one source, with the rule id attached. |
| `anti-slop/check-ui-guidelines.mjs` | `validateRules` | Config problems a typo would otherwise hide: an unknown rule id (disabled |
| `anti-slop/check-ui-guidelines.mjs` | `applySeverity` | Apply config severities; `off` rules are skipped, default is warn. |
| `anti-slop/check-ui-guidelines.mjs` | `collectFindings` | All findings under a scan root, with severities applied. |
| `anti-slop/check-ui-guidelines.mjs` | `vendorIgnorePaths` | Vendor roots detected from a marker, never guessed from a folder name. |
| `anti-slop/check-ui-guidelines.mjs` | `RULES` | The rule table lives in ui-rules.mjs; re-exported so the gate stays the entry point. |
| `anti-slop/check-ui-guidelines.mjs` | `ruleSeverity` | Severity for one rule; anything unrecognised falls back to warn. |
| `anti-slop/claims.mjs` | `normaliseClaimPath` | Slash-normalised, `./`-stripped, trailing-slash-free path. |
| `anti-slop/claims.mjs` | `claimMatchesPath` | True when a claimed path covers a file: an exact file, a directory, or a glob. |
| `anti-slop/claims.mjs` | `loadClaims` | Live claims under `root`. Expired entries are skipped silently (a crashed |
| `anti-slop/claims.mjs` | `claimsTouching` | Claims that cover at least one of `files`. `owner` is the caller's own id; |
| `anti-slop/claims.mjs` | `formatClaim` | One advisory line: who is working where, and what overlaps. |
| `anti-slop/claims.mjs` | `CLAIMS_DIR` | Directory holding one claim file per owner, repo-relative. |
| `anti-slop/claims.mjs` | `CLAIMS_VERSION` | The only schema this reader understands. |
| `anti-slop/claude-decision.mjs` | `usesClaude` | True when `reuse.decision` hands the decision to Claude rather than the OpenCode cascade. |
| `anti-slop/claude-decision.mjs` | `claudeModel` | The model a Claude decision uses: the configured one, else the provider's Haiku. |
| `anti-slop/claude-decision.mjs` | `claudePrompt` | The question as one JSON document: the job and every candidate with its code. |
| `anti-slop/claude-decision.mjs` | `checkClaudeAnswer` | Turn Claude's answer into a decision, trusting only what can be checked against the shortlist. |
| `anti-slop/claude-decision.mjs` | `askClaudeJson` | Ask the configured provider `{ name, system, schema, prompt }`; resolves to the JSON answer. Throws with a printable message. |
| `anti-slop/claude-decision.mjs` | `askClaude` | Ask which candidate does the job. Throws with a printable message; the caller falls back. |
| `anti-slop/claude-decision.mjs` | `resolveClaude` | The local Claude Code, or null. CLAUDE_BIN names one that is not on PATH. |
| `anti-slop/claude-decision.mjs` | `CLAUDE_PROVIDERS` | Who can run Claude Haiku for the reuse decision. |
| `anti-slop/cli.mjs` | `parseFlags` | Parse CLI flags uniformly across gate scripts. |
| `anti-slop/cli.mjs` | `isMainModule` | True when this module is the process entry point, not an imported library. |
| `anti-slop/cli.mjs` | `bootstrapGate` | Common gate bootstrap: handle -h/--help with `usage`, parse flags per `spec`, |
| `anti-slop/cli.mjs` | `collectPathFiles` | Resolve explicit path arguments (files or directories) into { full, rel } |
| `anti-slop/cli.mjs` | `gateSource` | Text a gate must judge for a resolved file: its staged content when collected with `staged`, else the disk. |
| `anti-slop/cli.mjs` | `toScanRelative` | Rewrite per-file `rel` to be relative to the scan root, matching what the |
| `anti-slop/cli.mjs` | `resolveScanTarget` | Resolve the scan root given to a gate (--src): accepts a directory (walked) |
| `anti-slop/cli.mjs` | `gateArgs` | bootstrapGate plus the standard positional validation most gates share. |
| `anti-slop/cli.mjs` | `outputMode` | `full` \| `summary` for a gate's report. A flag wins over the repo default so |
| `anti-slop/cli.mjs` | `applyIgnorePaths` | Filter resolved files by a docs/duplicates-style ignore-path config: |
| `anti-slop/cli.mjs` | `globToRegex` | Convert a glob (`**`, `*`, `?`) into a RegExp tested against '/'-separated |
| `anti-slop/cli.mjs` | `matchesAnyGlob` | True when relPath matches any ignore glob. |
| `anti-slop/cli.mjs` | `gateFiles` | Files a per-file gate judges: the given paths (staged content with |
| `anti-slop/cli.mjs` | `RATCHET_FLAGS` | Flags every baseline-aware gate accepts; spread into `spec` beside the gate's own. `--force` comes from gateArgs. |
| `anti-slop/config.mjs` | `scanExtensions` | The scan extension set for a gate run: `config.scan.extensions` (a preset |
| `anti-slop/config.mjs` | `embeddingOptions` | Resolve `reuse.embedding`: `enabled` defaults to false, and `models` prefers |
| `anti-slop/config.mjs` | `loadConfig` | Reads `anti-slop.config.json` from process.cwd() (repo root), returning the |
| `anti-slop/config.mjs` | `EMBEDDING_CONFIG_DEFAULTS` | Defaults for `reuse.embedding`: off unless a repo opts in. Endpoint and |
| `anti-slop/context-baseline.mjs` | `parseContextBlock` | The totals recorded in a generated block, or null when they cannot be read. |
| `anti-slop/context-baseline.mjs` | `contextDrift` | What moved between the recorded block and this tree, largest change first. |
| `anti-slop/context-baseline.mjs` | `formatDrift` | One line per moved group, in the shape the stale-baseline error prints. |
| `anti-slop/context-baseline.mjs` | `CONTEXT_GROUPS` | The groups a block records, in the order `renderBlock` writes them. |
| `anti-slop/context-mode.mjs` | `isContextMode` | True when `value` is a mode this kit understands. |
| `anti-slop/context-mode.mjs` | `readContextMode` | The recorded mode, or the default when the repo predates modes. |
| `anti-slop/context-mode.mjs` | `writeContextMode` | Record the mode in the install marker, leaving the version (and anything else) alone. |
| `anti-slop/context-mode.mjs` | `CONTEXT_MODES` | Accepted values, most verbose first. |
| `anti-slop/context-mode.mjs` | `DEFAULT_CONTEXT_MODE` | What an install gets when nothing is recorded or asked for. |
| `anti-slop/context-mode.mjs` | `MARKER_REL` | Where the mode is recorded, repo-relative. |
| `anti-slop/context-mode.mjs` | `DIGEST_INSTRUCTION` | The digest instruction lean mode does not register. |
| `anti-slop/css-utilities.mjs` | `extractCssUtilities` | Utilities and shared classes declared in one stylesheet. |
| `anti-slop/doc-collisions.mjs` | `summaryTokens` | Words and identifiers of a summary that could carry meaning. |
| `anti-slop/doc-collisions.mjs` | `tokenWeights` | Inverse document frequency per token across every summary being compared. |
| `anti-slop/doc-collisions.mjs` | `overlapScore` | IDF-weighted overlap of two token lists: shared weight / combined weight. |
| `anti-slop/doc-collisions.mjs` | `findCollisions` | Pairs of entries in one file whose summaries overlap on distinctive words. |
| `anti-slop/embedding-providers.mjs` | `pickLocalModel` | The embedding model to use from a local server's list, or null when it has none. |
| `anti-slop/embedding-providers.mjs` | `usesPrompts` | Whether text sent to `model` is labelled as a query or a document. Gemma is |
| `anti-slop/embedding-providers.mjs` | `promptedText` | `text` as `model` expects it for `role` ('query' \| 'document'); unknown models get it unchanged. |
| `anti-slop/embedding-providers.mjs` | `embeddingBody` | Request body for one batch. Voyage names the role and the dimension its own way. |
| `anti-slop/embedding-providers.mjs` | `EMBEDDING_PROVIDERS` | Provider presets, in the order setup lists them. `paid` providers are only |
| `anti-slop/embeddings.mjs` | `modelList` | The ordered model list: `models`, else the back-compatible singular |
| `anti-slop/embeddings.mjs` | `opencodeSessionKey` | Read the OpenCode session token from `opencode auth export`, when usable. |
| `anti-slop/embeddings.mjs` | `credentialAdvice` | How to supply a missing embedding credential, for the endpoint actually configured. |
| `anti-slop/embeddings.mjs` | `embedTexts` | Embed `texts`, trying each configured model in order. A model failure (HTTP, |
| `anti-slop/embeddings.mjs` | `cosine` | Cosine similarity of two equal-length vectors. |
| `anti-slop/embeddings.mjs` | `entryText` | The text a registry entry is embedded as: what it is, and what it is for. |
| `anti-slop/embeddings.mjs` | `embedCorpus` | Embed every entry once, so N jobs do not re-embed the corpus. `deps.text` |
| `anti-slop/embeddings.mjs` | `corpusKey` | Stable key for a corpus: the ordered model list, the endpoint, the dimension |
| `anti-slop/embeddings.mjs` | `jsonlVectorStore` | Minimal vector store, one JSONL file per corpus: the header (key, model list, |
| `anti-slop/embeddings.mjs` | `cachedCorpus` | Embed a corpus, reusing an on-disk copy when the key matches. A deep query |
| `anti-slop/embeddings.mjs` | `rankWithCorpus` | Rank a pre-embedded corpus against one job description. |
| `anti-slop/embeddings.mjs` | `EMBEDDING_DEFAULTS` | Defaults chosen for cost: the cheapest Go embedding model. |
| `anti-slop/eval-surfaces.mjs` | `scoreCandidates` | Score a candidate list against labels; pure, so it is unit-testable. |
| `anti-slop/eval-surfaces.mjs` | `scoreGroups` | Score capability groupings against labelled groups; proposals are id-based. |
| `anti-slop/find-reuse.mjs` | `embeddingFailureClass` | The reason class of an embedding failure, short enough for one warn line. |
| `anti-slop/find-reuse.mjs` | `indexedCandidates` | Try the cached embedding index for one job. Never throws: success returns the |
| `anti-slop/gate-report.mjs` | `capRows` | Cap a row list for `summary` mode. `full` always returns every row and hides |
| `anti-slop/gate-report.mjs` | `printHidden` | One line saying how many rows a summary hid; prints nothing when none were. |
| `anti-slop/gate-report.mjs` | `firstPerKey` | Rows deduped by key, first occurrence kept, order preserved. For gates that |
| `anti-slop/gate-report.mjs` | `HIDDEN_HINT` | The phrase every hidden tail ends with; one definition, so it cannot drift. |
| `anti-slop/git-hooks.mjs` | `locateHooks` | Locate the hooks directory git uses for `root`: `{ dir, custom, shared }`. |
| `anti-slop/lib.mjs` | `isGenerated` | True when relPath is a generated artifact (see GENERATED_FILE). |
| `anti-slop/lib.mjs` | `walk` | Recursively list source files under `dir`, as { full, rel } with '/'-separated rel paths. |
| `anti-slop/lib.mjs` | `stripNoise` | Remove comments and blank string contents so brace/regex analysis is |
| `anti-slop/lib.mjs` | `stripComments` | Remove comments while KEEPING string contents verbatim — used where the |
| `anti-slop/lib.mjs` | `tokenize` | Tokenize stripped source into normalized tokens [{ t, line }] (1-based lines): strings -> `<str>`, numbers -> `<num>`, identifiers/symbols stay literal. |
| `anti-slop/lib.mjs` | `lineOf` | 1-based line number of char index `idx` within comment/string-stripped source. |
| `anti-slop/lib.mjs` | `parseLimitExceptions` | Parse `// anti-slop: <limit> <value> — <reason>` declarations. |
| `anti-slop/lib.mjs` | `isControlFlow` | True when the `{` at openBraceIdx opens a control-flow block (if/for/while/ |
| `anti-slop/lib.mjs` | `isFunctionBody` | True when the `{` at openBraceIdx opens a function/method body rather than a |
| `anti-slop/lib.mjs` | `jsdocBefore` | Returns the first line of the JSDoc/TSDoc block immediately preceding |
| `anti-slop/lib.mjs` | `extractExports` | Extract exported declarations from source: [{ name, kind, index, desc }]. |
| `anti-slop/lib.mjs` | `EXCLUDE_DIRS` | Directories never scanned by the gates (deps, build output, tests, tooling). |
| `anti-slop/lib.mjs` | `IGNORE_FILE` | Filename patterns never gated: test/spec/story files (any JS/TS extension incl. mjs/mts) and type declaration shims. |
| `anti-slop/lib.mjs` | `GENERATED_FILE` | Generated files that must never be gated (sizes/counts are machine-owned). |
| `anti-slop/lib.mjs` | `SOURCE_EXT` | Source file extensions the gates scan. |
| `anti-slop/lib.mjs` | `TEST_FILE` | Filenames of test/spec files — excluded from gates by default, included when |
| `anti-slop/lib.mjs` | `LIMIT_NAMES` | Limits a file may declare an exception for, via |
| `anti-slop/measure-context.mjs` | `estimateTokens` | Token estimate for prose: chars / 4, rounded up. |
| `anti-slop/measure-context.mjs` | `parseFrontmatter` | Frontmatter fields the harness shows: name and description, nothing else. |
| `anti-slop/measure-context.mjs` | `collectContext` | Everything the harness loads by default, grouped and totalled. |
| `anti-slop/measure-context.mjs` | `renderBlock` | The generated markdown block, markers included. |
| `anti-slop/measure-context.mjs` | `writeContextBlock` | Rewrite the generated block in `file`, leaving the prose around it alone. |
| `anti-slop/measure-context.mjs` | `blockMatches` | True when the block in `file` already matches `report` (the CI check). |
| `anti-slop/provider-credential.mjs` | `isOpencodeEndpoint` | True when a request to `endpoint` goes to OpenCode over HTTPS, so its session and default key may be sent. |
| `anti-slop/provider-credential.mjs` | `isLoopbackEndpoint` | True for a server on this machine, which may need no key at all. |
| `anti-slop/provider-credential.mjs` | `keyEnvFor` | The environment variable that holds the key for `endpoint`: the configured |
| `anti-slop/react-churn-list.mjs` | `isComponentTagName` | True for JSX component convention names (uppercase or dotted member). |
| `anti-slop/react-churn-list.mjs` | `mapCallbacks` | Inline `.map()` callbacks with their receiver and body interior range. |
| `anti-slop/react-churn-list.mjs` | `componentBodies` | Same-file component declarations mapped to their body interior range. |
| `anti-slop/react-churn-list.mjs` | `tagsInRange` | JSX-looking opening tags inside `range`. A tag immediately after an |
| `anti-slop/react-churn-list.mjs` | `derivedDeclarations` | Top-level `const`/`let`/`var` declarations inside a callback body whose |
| `anti-slop/react-churn-scan.mjs` | `matching` | Index of the matching closing bracket for `openIdx`, or -1. |
| `anti-slop/react-churn-scan.mjs` | `bracketDelta` | Bracket nesting delta for one character. |
| `anti-slop/react-churn-scan.mjs` | `stripForScan` | Remove comments and blank code-string contents while keeping newlines. |
| `anti-slop/react-churn-scan.mjs` | `trimRange` | Trimmed range `{ start, end, text }` inside `code`. |
| `anti-slop/react-churn-scan.mjs` | `splitTopLevel` | Split `code[start, end)` on top-level commas, returning trimmed ranges. |
| `anti-slop/react-churn-scan.mjs` | `freshKind` | Classify an expression that creates a fresh reference: `object literal`, |
| `anti-slop/react-churn-scan.mjs` | `derivedKind` | Name of a derived collection allocation (`filter()`, `values()`, `Set()`), |
| `anti-slop/react-churn-scan.mjs` | `scanTags` | JSX opening tags with their attributes. Handles quoted, braced and spread |
| `anti-slop/react-churn-scan.mjs` | `findMemoDeclarations` | Same-file `memo(...)`/`React.memo(...)` declarations mapped to whether they |
| `anti-slop/react-churn-scan.mjs` | `topLevelArrow` | Index of the first top-level `=>` in `text`, or -1. |
| `anti-slop/react-churn-scan.mjs` | `storeSelectorExpressions` | Inline selector expressions passed to `use*Store`, `useStore` or |
| `anti-slop/react-churn-scan.mjs` | `effectDependencyExpressions` | Dependency expressions in `useEffect`/`useLayoutEffect`/`useInsertionEffect` |
| `anti-slop/react-churn-scan.mjs` | `collectionChains` | Chains of two or more allocating collection calls outside `useMemo` or |
| `anti-slop/react-churn.mjs` | `detect` | Every finding in one source, with the rule id attached and deterministic |
| `anti-slop/react-churn.mjs` | `DEFAULT_HEAVY_COMPONENTS` | Built-in heavy components; `reactChurn.heavyComponents` adds repo names. |
| `anti-slop/react-churn.mjs` | `RULES` | Rule table. Each check returns [{ line, message }] for one scanned source. |
| `anti-slop/release-review.mjs` | `tagMatches` | True when a tag name (with or without refs/tags/) matches the configured glob. |
| `anti-slop/release-review.mjs` | `resolveTargetTree` | Resolve a release target rev to its commit and exact git tree hash. |
| `anti-slop/release-review.mjs` | `resolveReleaseBase` | The merge-base of the configured release baseRef and the target commit. If |
| `anti-slop/release-review.mjs` | `workingTreeTree` | Git tree hash of the working tree, including uncommitted tracked changes and |
| `anti-slop/release-review.mjs` | `evaluateReviewRecord` | Validate one record against the configured verdict and must-fix counts. |
| `anti-slop/release-review.mjs` | `readReviewRecords` | Every JSON record under `recordDir`; unreadable files are ignored. |
| `anti-slop/release-review.mjs` | `findReviewRecord` | The latest record for this exact base commit and tree, or null. |
| `anti-slop/release-review.mjs` | `releaseReviewDecision` | Pure release decision from the review scope, matching record and verdict rule. |
| `anti-slop/release-review.mjs` | `writeReviewRecord` | Write one review record into `recordDir`; returns the absolute file path. |
| `anti-slop/release-review.mjs` | `DEFAULT_RECORD_DIR` | Default directory holding untracked review records. |
| `anti-slop/resolve-cli.mjs` | `shimTarget` | The program a Windows `.cmd` shim wraps, or null. The bundled `node.exe` a shim may name first is not it. |
| `anti-slop/resolve-cli.mjs` | `resolveCli` | `{ cmd, prefix }` to spawn `name` with, or null when it is not installed. `override` is an explicit path, tried first. |
| `anti-slop/reuse-arms.mjs` | `hybridOrdering` | The hybrid ordering: embeddings choose the pool (recall), the lexical + usage |
| `anti-slop/reuse-arms.mjs` | `unionPool` | Merge two candidate lists, first occurrence first (lexical before embeddings). |
| `anti-slop/reuse-arms.mjs` | `sourceExcerptReader` | A cached reader for source excerpts, used by the `code` and `both` embedding |
| `anti-slop/reuse-arms.mjs` | `measureArms` | Run every requested arm for one labelled repo: lexical baseline first, then |
| `anti-slop/reuse-arms.mjs` | `EMBEDDING_TEXT_MODES` | Embedding signal variants: purpose prose, source excerpt, or both. |
| `anti-slop/reuse-decision.mjs` | `decisionKey` | Stable key for a decision: the job, every candidate's text and kind, the |
| `anti-slop/reuse-decision.mjs` | `askReuse` | Which candidate does the job, from whichever provider `reuse.decision` names; the OpenCode cascade when it names none. |
| `anti-slop/reuse-decision.mjs` | `cachedDecision` | Ask for a decision, reusing an on-disk answer when the key matches. A deep |
| `anti-slop/reuse-decision.mjs` | `cachedAnswer` | A model's answer from disk when `key` matches, else a fresh one, kept for next time. |
| `anti-slop/reuse-decision.mjs` | `loadReuseConfig` | Reuse config with the local override merged in. `anti-slop.local.json` is for |
| `anti-slop/reuse-decision.mjs` | `resolveOpencode` | Resolve a runnable `opencode` (Node cannot spawn the Windows .cmd shims). |
| `anti-slop/reuse-decision.mjs` | `buildDecisionBody` | One System One choice over the candidates, plus an explicit "none". |
| `anti-slop/reuse-decision.mjs` | `buildHttpBody` | Direct System One request (TypeSafe shape) for keys outside OpenCode Go. |
| `anti-slop/reuse-decision.mjs` | `askOpencode` | Ask the local OpenCode server; throws with a message safe to print. |
| `anti-slop/reuse-decision.mjs` | `parseDecision` | Normalise either response shape into { model, chosen, probability, probabilities }. |
| `anti-slop/reuse-decision.mjs` | `askHttp` | Direct HTTP call to a System One endpoint (OpenCode Go or TypeSafe). |
| `anti-slop/reuse-decision.mjs` | `askDecision` | Try each configured decision model in order, free first, falling through on |
| `anti-slop/reuse-decision.mjs` | `readKey` | The direct key from the environment or the local override, never printed. OPENCODE_API_KEY is assumed only for OpenCode's own endpoint. |
| `anti-slop/reuse-decision.mjs` | `DEFAULT_ENDPOINT` | System One endpoint used when the OpenCode CLI is not available. |
| `anti-slop/reuse-registry.mjs` | `buildRegistry` | Every registry entry: surfaces, documented exports and installed dependencies. |
| `anti-slop/reuse-registry.mjs` | `noSourceWarning` | A warning naming the scanned root when the registry holds no SOURCE entry, |
| `anti-slop/reuse-registry.mjs` | `rankReuse` | Rank entries lexically; ties go to the more shared entry, then to order. |
| `anti-slop/reuse-registry.mjs` | `shortlist` | Candidates for the semantic pass. Every surface is included (lexically ranked |
| `anti-slop/reuse-scope.mjs` | `isSurfacePath` | True when a path names a user-facing surface file. |
| `anti-slop/reuse-scope.mjs` | `nameStatus` | Changed paths with their status: [{ status, old, path }]. |
| `anti-slop/reuse-scope.mjs` | `capabilitiesIn` | Every @surface capability in a source string. |
| `anti-slop/reuse-scope.mjs` | `newCapabilities` | Capabilities declared now but not in the base version of the file. |
| `anti-slop/reuse-scope.mjs` | `scopeDecision` | Pure decision: which reuse reasons the change produces. |
| `anti-slop/reuse-scoring.mjs` | `acceptedIds` | Every id a label accepts: `expected` (id or array) plus `also`. |
| `anti-slop/reuse-scoring.mjs` | `unresolvedLabels` | Labels whose accepted ids are all absent from the registry. That is a |
| `anti-slop/reuse-scoring.mjs` | `scoreRanking` | Precision@k for a list of labelled jobs; `rank` maps (entries, job) to ids. |
| `anti-slop/reuse-scoring.mjs` | `combineScores` | Merge per-repo scores into one figure. Hits and jobs are summed, so a repo |
| `anti-slop/reuse-usage.mjs` | `parseImports` | Import clauses in one source: [{ spec, names: [{ imported, local }] }]. |
| `anti-slop/reuse-usage.mjs` | `parseReExports` | Named re-exports in one source: `export { a, b as c } from './x'`. A barrel |
| `anti-slop/reuse-usage.mjs` | `isWired` | Whether a local binding is referenced outside its own import clause. |
| `anti-slop/reuse-usage.mjs` | `buildUsage` | Usage per `file#export`: `{ importers, wired }` where both are sets of |
| `anti-slop/reuse-usage.mjs` | `usageFor` | Usage for one entry: shared (2+ importers), local (1), unused (0). |
| `anti-slop/reuse-verdict.mjs` | `advise` | Map a decision onto advice; thresholds are deliberately conservative. |
| `anti-slop/reuse-verdict.mjs` | `lexicalVerdict` | The free pre-flight verdict from the lexical ranking alone. |
| `anti-slop/reuse-verdict.mjs` | `shownFor` | What the model saw, its choice first and then by probability where it gave any; `fallback` without a decision. |
| `anti-slop/reuse-verdict.mjs` | `LEXICAL_DECISIVE` | Thresholds for the free first pass. Deliberately conservative: a wrong |
| `anti-slop/review-scope.mjs` | `resolveBase` | The merge-base with the mainline, falling back to the parent commit. |
| `anti-slop/review-scope.mjs` | `changedFiles` | Changed files and line counts between base and the working tree (so |
| `anti-slop/review-scope.mjs` | `reviewDecision` | Decide whether a review is warranted. Pure: no printing, no exit. |
| `anti-slop/reword-job.mjs` | `distinctWordings` | Usable other wordings: trimmed, distinct from each other and from the job. |
| `anti-slop/reword-job.mjs` | `rewordJob` | Ask Claude Haiku for other wordings of `job`; cached, because a new wording would also re-ask the judge. |
| `anti-slop/reword-job.mjs` | `widenPool` | `pool` followed by the best new entries from other rankings. An entry several rankings place high comes first. |
| `anti-slop/reword-job.mjs` | `widenByWordings` | `pool` widened by searching `entries` for each wording: by words, and through `embedded(wording)` where there is an index. |
| `anti-slop/reword-job.mjs` | `rankWordings` | Lexical ranking over several wordings of one job: each entry keeps the coverage of the wording that fits it best. |
| `anti-slop/rule-config.mjs` | `ruleGateArgs` | Shared CLI bootstrap for the rule-table gates: flags + baseline validation. |
| `anti-slop/rule-config.mjs` | `printRuleList` | Print one `id<TAB>summary` row per rule for `--list`. |
| `anti-slop/rule-config.mjs` | `ruleSeverity` | Severity for one rule; anything unrecognised falls back to warn. |
| `anti-slop/rule-config.mjs` | `validateRuleConfig` | Find unknown rule ids and bad severities before a gate runs. |
| `anti-slop/rule-config.mjs` | `applyRuleSeverity` | Apply config severities; `off` rules are skipped, default is warn. |
| `anti-slop/rule-config.mjs` | `reportRuleConfigWarnings` | Print unknown-rule and bad-severity warnings for one config section. |
| `anti-slop/rule-config.mjs` | `reportRuleFindings` | One line per finding, or one summary row per rule with its count and first |
| `anti-slop/rule-config.mjs` | `SEVERITIES` | Valid per-rule severities. |
| `anti-slop/rule-gate.mjs` | `collectRuleFindings` | Collect findings from every scanned file under `srcAbs`, applying ignore |
| `anti-slop/rule-gate.mjs` | `runRuleGate` | Run one rule-table gate end to end. The gate supplies its rule table, |
| `anti-slop/run-gates.mjs` | `stagedFiles` | Files the pre-commit hook checks: staged code, excluding the vendored kit. |
| `anti-slop/run-gates.mjs` | `extraGates` | Repo-owned gates from `anti-slop.config.json` `gates.extra`: |
| `anti-slop/run-gates.mjs` | `treeHash` | A fingerprint of what the gates would read: HEAD, the status/diff of tracked |
| `anti-slop/run-gates.mjs` | `gatesDecision` | Skip only when the tree matches a previous pass AND that pass ran every |
| `anti-slop/run-gates.mjs` | `GATES` | The blocking gates, in the order they run. Args are empty on purpose: the |
| `anti-slop/run-project-checks.mjs` | `detectPackageManager` | Detect the package manager from the lockfile present in `dir`. |
| `anti-slop/run-project-checks.mjs` | `typecheckCommand` | The local-binary execution for `tsc --noEmit`, per package manager. |
| `anti-slop/run-project-checks.mjs` | `cleanGitEnv` | Environment for the project's own commands. Git hooks export GIT_DIR (and |
| `anti-slop/scan-untrusted.mjs` | `scanText` | Findings for one block of untrusted text, sorted by line then severity. |
| `anti-slop/scan-untrusted.mjs` | `summarise` | Counts by severity, plus the highest severity present. |
| `anti-slop/scan-untrusted.mjs` | `SEVERITY_ORDER` | Severity ranking; `--fail-on` compares against it. |
| `anti-slop/scan-untrusted.mjs` | `RULES` | Line-oriented patterns. Severity is about consequence, not confidence: a |
| `anti-slop/setup-decision.mjs` | `detectDeciders` | Who can judge on this machine: one row per provider with `available`, `model` and why. Offer the rows; do not choose from them. |
| `anti-slop/setup-decision.mjs` | `decisionSection` | The `reuse.decision` section for a choice. |
| `anti-slop/setup-decision.mjs` | `isDecisionChoice` | True for a provider name `--decisions` accepts. |
| `anti-slop/setup-decision.mjs` | `offerDecision` | The installer's step: an explicit choice is applied; otherwise it asks once, at a terminal. Nothing is chosen from what it finds. |
| `anti-slop/setup-embeddings.mjs` | `detectProviders` | What this machine can use for embeddings: one row per provider with |
| `anti-slop/setup-embeddings.mjs` | `embeddingSection` | The complete `reuse.embedding` section for a choice; every field explicit, so no older endpoint or key shows through. |
| `anti-slop/setup-embeddings.mjs` | `isEmbeddingChoice` | True for a value `--embeddings` and `--use` accept. |
| `anti-slop/setup-embeddings.mjs` | `readReuse` | The `reuse` section saved in a repo, this machine's choices over the shared ones. |
| `anti-slop/setup-embeddings.mjs` | `saveReuseChoice` | Replace one `reuse` section in a config file, leaving every other key as it was. Throws on unparsable JSON. |
| `anti-slop/setup-embeddings.mjs` | `describeProvider` | One line of a provider list: number, name, whether it can be used, and what it costs. |
| `anti-slop/setup-embeddings.mjs` | `askProvider` | Ask which detected provider to use; resolves to a provider id, or null when nothing was chosen. |
| `anti-slop/setup-embeddings.mjs` | `askAtTerminal` | `askProvider` at a real terminal; null without one, so CI and piped runs never block. `detect` runs only when there is someone to ask. |
| `anti-slop/setup-embeddings.mjs` | `offerEmbeddings` | The installer's step. An explicit choice is applied as given; otherwise it |
| `anti-slop/source-lexer.mjs` | `nonCodeSpans` | Locate comments, string-like literals and JSX text in JS/TS/JSX source; use |
| `anti-slop/surface-candidates.mjs` | `findCandidates` | Candidates in one file. `declarations` comes from `scanDeclarations`, so the |
| `anti-slop/surface-candidates.mjs` | `collectCandidates` | Every candidate under a scan root, with the number of files read and the |
| `anti-slop/surface-candidates.mjs` | `printCandidates` | Print the candidate list; high confidence, then shell-reachable, then path. |
| `anti-slop/surface-candidates.mjs` | `CANDIDATE_EXT` | Extensions worth scanning. JSX is excluded: the gate's suffix detection |
| `anti-slop/surface-classify.mjs` | `buildClassifyItems` | One item per file: the first candidate, with a real excerpt. |
| `anti-slop/surface-classify.mjs` | `parseDecisions` | Pull decision objects out of a transcript: strict array, loose array, or lines. |
| `anti-slop/surface-classify.mjs` | `verifyDecisions` | Decisions keyed by file, with the evidence quote verified against the excerpt. |
| `anti-slop/surface-classify.mjs` | `askChat` | Chat call through the OpenCode CLI. `session` uses the configured model. |
| `anti-slop/surface-classify.mjs` | `buildClassifyHttpBody` | System One body for the direct-endpoint fallback: one choice per item. |
| `anti-slop/surface-classify.mjs` | `parseHttpDecisions` | Decisions from a System One response; no quote to verify, probability kept. |
| `anti-slop/surface-classify.mjs` | `loadCache` | Cached decisions for a repo, keyed by file::name with the excerpt hash. |
| `anti-slop/surface-classify.mjs` | `saveCache` | Persist decisions; no-op when nothing new was learned. |
| `anti-slop/surface-classify.mjs` | `ageOf` | Human age of an ISO timestamp: '0m', '25m', '2h', '3d'. |
| `anti-slop/surface-classify.mjs` | `classifyCandidates` | Filter system-reachable candidates with the first model that answers. |
| `anti-slop/surface-classify.mjs` | `CLASSIFY_MODELS` | Free models, then the paid fallback, then the session model — the same |
| `anti-slop/surface-extract.mjs` | `extractSurfaces` | Every surface declaration in one file. An explicit `@surface`/`@primitive` |
| `anti-slop/surface-extract.mjs` | `collectSurfaces` | Every declared surface, primitive and undeclared surface under `srcAbs`. |
| `anti-slop/surface-groups.mjs` | `purposeAbove` | The "When to use" line above a declaration, or its first doc line. |
| `anti-slop/surface-groups.mjs` | `buildGroupItems` | One item per candidate file, seeded with a job when classification wrote one. |
| `anti-slop/surface-groups.mjs` | `parseJobs` | `[{id:"g1",job:"..."}]` from a transcript; tolerant of unquoted keys. |
| `anti-slop/surface-groups.mjs` | `ensureJobs` | Attach a job to every item: classified, batched chat, then the doc line. |
| `anti-slop/surface-groups.mjs` | `buildSameScreenBody` | Decision body that asks about the SCREEN, not the job. Tabs of one dialog |
| `anti-slop/surface-groups.mjs` | `buildSameScreenHttpBody` | System One shape of the same question, for the direct endpoint. |
| `anti-slop/surface-groups.mjs` | `loadGroupCache` | Cached groups for a candidate set, keyed by file+job. |
| `anti-slop/surface-groups.mjs` | `suggestGroups` | Propose groupings: the DOM map first (deterministic), then the decision model |
| `anti-slop/surface-groups.mjs` | `printGroups` | Print the proposals, with the files each one covers. |
| `anti-slop/surface-groups.mjs` | `SAME_JOB_THRESHOLD` | A calibrated decision below this is not treated as "same job". |
| `anti-slop/surface-rank.mjs` | `jobTokens` | Lowercase word tokens, minus stopwords. |
| `anti-slop/surface-rank.mjs` | `rankSurfaces` | Rank declared surfaces against a plain-language job description. |
| `anti-slop/surface-reach.mjs` | `findRoots` | UI and system roots. `files` are the scan entries, so a name heuristic only |
| `anti-slop/surface-reach.mjs` | `reachability` | Reach sets for the scan root. `ui` is reachable from a UI root, `system` from |
| `anti-slop/surface-reach.mjs` | `tierFor` | Candidate tier: ui, system (reachable, but not from a UI root), unreached. |
| `anti-slop/surface-scan.mjs` | `scanDeclarations` | Exported declarations at the top level, found from the token stream rather |
| `anti-slop/surface-screens.mjs` | `extractArtifacts` | Ids a file declares and ids it looks up, both with provenance. |
| `anti-slop/surface-screens.mjs` | `buildFamilies` | Cluster ids by longest common prefix. Returns [{ prefix, ids }]; a cluster |
| `anti-slop/surface-screens.mjs` | `screenMap` | Proposed screen groups for a candidate set. |
| `anti-slop/ui-rules.mjs` | `context` | Shared context: source, scanned tags and a line helper. |
| `anti-slop/ui-rules.mjs` | `classFamilies` | Counts per family for a literal class list: [[family, count]] in fixed order. |
| `anti-slop/ui-rules.mjs` | `RULES` | Rule table. Each check returns [{ line, message }]. |
| `anti-slop/upgrade-check.mjs` | `compareVersions` | Numeric semver comparison; pre-release tags are ignored. |
| `anti-slop/upgrade-check.mjs` | `hasAgentsProtocol` | True when AGENTS.md carries the kit's protocol block. |
| `anti-slop/upgrade-check.mjs` | `upgradeState` | Pure upgrade state from the facts the caller gathered. |
| `anti-slop/upgrade-check.mjs` | `latestVersion` | Latest published version, or null when offline / npm fails. |
| `anti-slop/upgrade-check.mjs` | `cachedLatest` | `latestVersion` behind an hour of memory. The check is advisory and mostly run |
| `anti-slop/upgrade-check.mjs` | `isIgnoredPath` | Gitignore-style path matching, enough for the patterns .prettierignore uses. |
| `anti-slop/upgrade-check.mjs` | `formatterDrift` | Kit-owned files a formatter would rewrite, from the installed manifest. A |
| `anti-slop/upgrade-check.mjs` | `doctorState` | Pure install-level doctor state: the half of "is this install armed?" that a |
| `anti-slop/upgrade-check.mjs` | `doctorFacts` | Gather the install-level facts the doctor judges; never writes. |
| `anti-slop/upgrade-check.mjs` | `HOOKS_MARKER` | The marker every generated hook carries. Bump the version in both templates |
| `anti-slop/upgrade-check.mjs` | `AGENTS_MARKER` | The marker the paste block carries. Stable on purpose: detection must not |

## Manual Notes

(Add notes here; they are preserved when the index is regenerated.)
