import { levenshtein, normalizeIngredient } from "./normalize";

export type IngredientIssue =
  | { type: "TYPO"; expected: string; observed: string; distance: number }
  | { type: "MISSING"; expected: string }
  | { type: "EXTRA"; observed: string }
  | { type: "OUT_OF_ORDER"; expected: string; observed: string }
  | { type: "AMBIGUOUS"; expected: string; candidates: string[] };

export type IngredientResult = { ok: boolean; issues: IngredientIssue[] };

/** A near match is a typo only if it is close in absolute and relative terms. */
function typoLimit(len: number): number {
  return Math.max(1, Math.min(2, Math.floor(len * 0.15)));
}

/** Longest increasing subsequence, returns the set of positions that stay in order. */
function lisPositions(seq: number[]): Set<number> {
  const n = seq.length;
  const best = new Array<number>(n).fill(1);
  const prev = new Array<number>(n).fill(-1);
  let end = -1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (seq[j] < seq[i] && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; }
    }
    if (end === -1 || best[i] > best[end]) end = i;
  }
  const keep = new Set<number>();
  for (let k = end; k !== -1; k = prev[k]) keep.add(k);
  return keep;
}

/** Rule 1.11. Both lists are in the order printed or mastered. Inputs are never sorted. */
export function checkIngredients(expected: string[], observed: string[]): IngredientResult {
  const exp = expected.map(normalizeIngredient);
  const obs = observed.map(normalizeIngredient);
  const issues: IngredientIssue[] = [];

  const matchOf = new Map<number, number>();   // expected index -> observed index
  const usedObs = new Set<number>();

  // Pass 1: exact matches
  exp.forEach((e, i) => {
    const j = obs.findIndex((o, idx) => o === e && !usedObs.has(idx));
    if (j !== -1) { matchOf.set(i, j); usedObs.add(j); }
  });

  // Pass 2: likely typos among what is left. Edit distance only suggests, it never proves.
  const typoPairs = new Set<number>();
  exp.forEach((e, i) => {
    if (matchOf.has(i)) return;
    const cands = obs
      .map((o, j) => ({ j, d: levenshtein(e, o) }))
      .filter((c) => !usedObs.has(c.j) && c.d <= typoLimit(e.length));
    if (cands.length === 1) {
      matchOf.set(i, cands[0].j);
      usedObs.add(cands[0].j);
      typoPairs.add(i);
      issues.push({ type: "TYPO", expected: expected[i], observed: observed[cands[0].j], distance: cands[0].d });
    } else if (cands.length > 1) {
      issues.push({ type: "AMBIGUOUS", expected: expected[i], candidates: cands.map((c) => observed[c.j]) });
    }
  });

  exp.forEach((_, i) => {
    if (!matchOf.has(i) && !issues.some((x) => x.type === "AMBIGUOUS" && x.expected === expected[i])) {
      issues.push({ type: "MISSING", expected: expected[i] });
    }
  });

  obs.forEach((_, j) => {
    if (!usedObs.has(j) && !issues.some((x) => x.type === "AMBIGUOUS" && x.candidates.includes(observed[j]))) {
      issues.push({ type: "EXTRA", observed: observed[j] });
    }
  });

  // Order: among matched pairs, observed positions must increase with expected positions.
  const pairs = [...matchOf.entries()].sort((a, b) => a[0] - b[0]);
  const keep = lisPositions(pairs.map((p) => p[1]));
  pairs.forEach(([ei, oj], idx) => {
    if (!keep.has(idx)) issues.push({ type: "OUT_OF_ORDER", expected: expected[ei], observed: observed[oj] });
  });

  return { ok: issues.length === 0, issues };
}
