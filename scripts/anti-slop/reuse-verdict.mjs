/**
 * reuse-verdict.mjs — what a ranking or a model's answer means for the person
 * asking: reuse, ambiguous or new, and which entries to show with it.
 *
 * Pure functions; ranking, model calls and printing live elsewhere.
 *
 * Zero dependencies (Node >= 18, ESM).
 */

/** Map a decision onto advice; thresholds are deliberately conservative. */
export function advise(decision, candidates, emptySrc = null) {
  const chosen = decision?.chosen;
  if (!chosen || chosen === 'none_of_these') {
    // An empty registry ranks nothing, so "new" here is not evidence of
    // absence - it is the tool telling you it looked at no components.
    if (emptySrc) return { verdict: 'new', reason: `registry is empty (nothing under '${emptySrc}'); not evidence of absence` };
    return { verdict: 'new', reason: 'no listed entry does this job' };
  }
  const entry = candidates.find((c) => c.id === chosen);
  if (!entry) return { verdict: 'new', reason: `model chose unknown entry ${chosen}` };
  // Claude gives a checked verdict instead of a probability.
  if (decision.verdict) return { verdict: decision.verdict, entry, probability: null, evidence: decision.evidence };
  if (decision.probability >= 0.7) {
    return { verdict: 'reuse', entry, probability: decision.probability };
  }
  if (decision.probability >= 0.35) {
    return { verdict: 'ambiguous', entry, probability: decision.probability };
  }
  return { verdict: 'new', entry, probability: decision.probability };
}

/** Thresholds for the free first pass. Deliberately conservative: a wrong
 * "new" reimplements a wheel, so weak-but-present overlap is ambiguous. */
export const LEXICAL_DECISIVE = { coverage: 0.66, gap: 0.25, weak: 0.2 };

/**
 * The free pre-flight verdict from the lexical ranking alone.
 *
 * - a strong match that clearly leads: `reuse`, no network needed;
 * - no entry at all: `new` (an empty registry cannot hide a match);
 * - no shared vocabulary, or a close race: `ambiguous` — the caller may spend
 *   an embedding and/or decision-model pass, or read the closest entry.
 *
 * Never returns `new` merely because one phrasing did not match: that is the
 * error that costs a reimplementation.
 */
export function lexicalVerdict(ranked) {
  const [top, second] = ranked;
  if (!top) return { verdict: 'new', reason: 'the registry has nothing to compare' };
  if (
    top.coverage >= LEXICAL_DECISIVE.coverage &&
    (!second || top.coverage - second.coverage >= LEXICAL_DECISIVE.gap)
  ) {
    return { verdict: 'reuse', entry: top, reason: 'a strong lexical match leads clearly' };
  }
  if (top.coverage < LEXICAL_DECISIVE.weak) {
    return {
      verdict: 'ambiguous',
      weak: true,
      entry: top,
      reason: 'no entry shares the job vocabulary; a paraphrase could still exist',
    };
  }
  return { verdict: 'ambiguous', entry: top, reason: 'the closest match is not clearly the same job' };
}

/** What the model saw, its choice first and then by probability where it gave any; `fallback` without a decision. */
export function shownFor(decision, candidates, fallback) {
  if (!decision) return fallback;
  if (decision.verdict) {
    const first = candidates.filter((entry) => entry.id === decision.chosen);
    return [...first, ...candidates.filter((entry) => entry.id !== decision.chosen)].slice(0, 6);
  }
  return Object.entries(decision.probabilities)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => candidates.find((entry) => entry.id === id))
    .filter(Boolean);
}
