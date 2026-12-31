# Component Index — digest

<!-- generated: run `node scripts/anti-slop/generate-component-index.mjs` to regenerate -->

72 modules, 342 exports under `scripts/`. Full "When to use" descriptions live in [docs/COMPONENT_INDEX.md](COMPONENT_INDEX.md) — grep it by concept before creating a component, hook, or utility (see `reuse-before-create`).

| Module | Exports |
|---|---|
| `anti-slop/add-reuse-labels.mjs` | 3: parseLabelBlocks, resolveLabel, mergeLabels |
| `anti-slop/affordance-policy.mjs` | 9: vendoredUi, configuredPrimitiveImports, signaturesIn, newSignatures, controlOwnerRules, validateControlOwners, untagged, ownerViolations, … (9) |
| `anti-slop/arming.mjs` | 7: reportArming, judgedArming, scanRootOrInert, parseArming, classifyGate, armingSummary, ARMING_STATES |
| `anti-slop/baseline.mjs` | 11: loadBaseline, saveBaseline, compareCounts, compareKindCounts, compareSets, baselineTotals, baselineDelta, validateBaselineArgs, … (11) |
| `anti-slop/catalog-doc.mjs` | 4: sameCatalog, catalogRowCount, checkCatalog, guardEmptyWrite |
| `anti-slop/check-affordances.mjs` | 8: extractAffordances, collectAffordances, findCollisions, SIGNATURES, signaturesIn, newSignatures, untagged, ownerViolations |
| `anti-slop/check-chrome.mjs` | 4: parseChromeTag, chromeSeverity, analyseChromeFile, CHROME_RULES |
| `anti-slop/check-class-literals.mjs` | 2: normaliseClassList, extractClassLiterals |
| `anti-slop/check-docs-links.mjs` | 5: repoMarkdownFiles, githubSlug, headingSlugs, extractLinks, checkMarkdown |
| `anti-slop/check-encoding.mjs` | 5: isSuspectMojibake, hasCorruptionMarkers, utf8ToCp1252String, repairDoubleEncodedUtf8, hasUtf8Bom |
| `anti-slop/check-imports.mjs` | 4: loadAliases, resolveSpecifier, buildImportGraph, findCycles |
| `anti-slop/check-surfaces.mjs` | 4: collectSurfaces, extractSurfaces, jobTokens, rankSurfaces |
| `anti-slop/check-ui-guidelines.mjs` | 7: detect, validateRules, applySeverity, collectFindings, vendorIgnorePaths, RULES, ruleSeverity |
| `anti-slop/claims.mjs` | 7: normaliseClaimPath, claimMatchesPath, loadClaims, claimsTouching, formatClaim, CLAIMS_DIR, CLAIMS_VERSION |
| `anti-slop/claude-decision.mjs` | 8: usesClaude, claudeModel, claudePrompt, checkClaudeAnswer, askClaudeJson, askClaude, resolveClaude, CLAUDE_PROVIDERS |
| `anti-slop/cli.mjs` | 14: parseFlags, isMainModule, bootstrapGate, collectPathFiles, gateSource, toScanRelative, resolveScanTarget, gateArgs, … (14) |
| `anti-slop/config.mjs` | 4: scanExtensions, embeddingOptions, loadConfig, EMBEDDING_CONFIG_DEFAULTS |
| `anti-slop/context-baseline.mjs` | 4: parseContextBlock, contextDrift, formatDrift, CONTEXT_GROUPS |
| `anti-slop/context-mode.mjs` | 7: isContextMode, readContextMode, writeContextMode, CONTEXT_MODES, DEFAULT_CONTEXT_MODE, MARKER_REL, DIGEST_INSTRUCTION |
| `anti-slop/css-utilities.mjs` | 1: extractCssUtilities |
| `anti-slop/doc-collisions.mjs` | 4: summaryTokens, tokenWeights, overlapScore, findCollisions |
| `anti-slop/embedding-providers.mjs` | 5: pickLocalModel, usesPrompts, promptedText, embeddingBody, EMBEDDING_PROVIDERS |
| `anti-slop/embeddings.mjs` | 12: modelList, opencodeSessionKey, credentialAdvice, embedTexts, cosine, entryText, embedCorpus, corpusKey, … (12) |
| `anti-slop/eval-surfaces.mjs` | 2: scoreCandidates, scoreGroups |
| `anti-slop/find-reuse.mjs` | 2: embeddingFailureClass, indexedCandidates |
| `anti-slop/gate-report.mjs` | 4: capRows, printHidden, firstPerKey, HIDDEN_HINT |
| `anti-slop/git-hooks.mjs` | 1: locateHooks |
| `anti-slop/lib.mjs` | 17: isGenerated, walk, stripNoise, stripComments, tokenize, lineOf, parseLimitExceptions, isControlFlow, … (17) |
| `anti-slop/measure-context.mjs` | 6: estimateTokens, parseFrontmatter, collectContext, renderBlock, writeContextBlock, blockMatches |
| `anti-slop/provider-credential.mjs` | 3: isOpencodeEndpoint, isLoopbackEndpoint, keyEnvFor |
| `anti-slop/react-churn-list.mjs` | 5: isComponentTagName, mapCallbacks, componentBodies, tagsInRange, derivedDeclarations |
| `anti-slop/react-churn-scan.mjs` | 13: matching, bracketDelta, stripForScan, trimRange, splitTopLevel, freshKind, derivedKind, scanTags, … (13) |
| `anti-slop/react-churn.mjs` | 3: detect, DEFAULT_HEAVY_COMPONENTS, RULES |
| `anti-slop/release-review.mjs` | 10: tagMatches, resolveTargetTree, resolveReleaseBase, workingTreeTree, evaluateReviewRecord, readReviewRecords, findReviewRecord, releaseReviewDecision, … (10) |
| `anti-slop/resolve-cli.mjs` | 2: shimTarget, resolveCli |
| `anti-slop/reuse-arms.mjs` | 5: hybridOrdering, unionPool, sourceExcerptReader, measureArms, EMBEDDING_TEXT_MODES |
| `anti-slop/reuse-decision.mjs` | 14: decisionKey, askReuse, cachedDecision, cachedAnswer, loadReuseConfig, resolveOpencode, buildDecisionBody, buildHttpBody, … (14) |
| `anti-slop/reuse-registry.mjs` | 4: buildRegistry, noSourceWarning, rankReuse, shortlist |
| `anti-slop/reuse-scope.mjs` | 5: isSurfacePath, nameStatus, capabilitiesIn, newCapabilities, scopeDecision |
| `anti-slop/reuse-scoring.mjs` | 4: acceptedIds, unresolvedLabels, scoreRanking, combineScores |
| `anti-slop/reuse-usage.mjs` | 5: parseImports, parseReExports, isWired, buildUsage, usageFor |
| `anti-slop/reuse-verdict.mjs` | 4: advise, lexicalVerdict, shownFor, LEXICAL_DECISIVE |
| `anti-slop/review-scope.mjs` | 3: resolveBase, changedFiles, reviewDecision |
| `anti-slop/reword-job.mjs` | 5: distinctWordings, rewordJob, widenPool, widenByWordings, rankWordings |
| `anti-slop/rule-config.mjs` | 8: ruleGateArgs, printRuleList, ruleSeverity, validateRuleConfig, applyRuleSeverity, reportRuleConfigWarnings, reportRuleFindings, SEVERITIES |
| `anti-slop/rule-gate.mjs` | 2: collectRuleFindings, runRuleGate |
| `anti-slop/run-gates.mjs` | 5: stagedFiles, extraGates, treeHash, gatesDecision, GATES |
| `anti-slop/run-project-checks.mjs` | 3: detectPackageManager, typecheckCommand, cleanGitEnv |
| `anti-slop/scan-untrusted.mjs` | 4: scanText, summarise, SEVERITY_ORDER, RULES |
| `anti-slop/setup-decision.mjs` | 4: detectDeciders, decisionSection, isDecisionChoice, offerDecision |
| `anti-slop/setup-embeddings.mjs` | 9: detectProviders, embeddingSection, isEmbeddingChoice, readReuse, saveReuseChoice, describeProvider, askProvider, askAtTerminal, … (9) |
| `anti-slop/source-lexer.mjs` | 1: nonCodeSpans |
| `anti-slop/surface-candidates.mjs` | 4: findCandidates, collectCandidates, printCandidates, CANDIDATE_EXT |
| `anti-slop/surface-classify.mjs` | 11: buildClassifyItems, parseDecisions, verifyDecisions, askChat, buildClassifyHttpBody, parseHttpDecisions, loadCache, saveCache, … (11) |
| `anti-slop/surface-extract.mjs` | 2: extractSurfaces, collectSurfaces |
| `anti-slop/surface-groups.mjs` | 10: purposeAbove, buildGroupItems, parseJobs, ensureJobs, buildSameScreenBody, buildSameScreenHttpBody, loadGroupCache, suggestGroups, … (10) |
| `anti-slop/surface-rank.mjs` | 2: jobTokens, rankSurfaces |
| `anti-slop/surface-reach.mjs` | 3: findRoots, reachability, tierFor |
| `anti-slop/surface-scan.mjs` | 1: scanDeclarations |
| `anti-slop/surface-screens.mjs` | 3: extractArtifacts, buildFamilies, screenMap |
| `anti-slop/ui-rules.mjs` | 3: context, classFamilies, RULES |
| `anti-slop/upgrade-check.mjs` | 11: compareVersions, hasAgentsProtocol, upgradeState, latestVersion, cachedLatest, isIgnoredPath, formatterDrift, doctorState, … (11) |

> Capped at 120 modules so it can be loaded into every session; the full index is the source of truth.
