/**
 * Rule 2.1. The inputs are glyph heights in pixels, measured on the same class of characters
 * (capitals and digits), never line boxes. The decision uses a band, not a hard line,
 * because a pixel of measurement error is a large fraction of a 10 px glyph.
 */
export type LegibilityVerdict = {
  ratio: number;
  lower: number;
  upper: number;
  status: "PASS" | "FAIL" | "NEEDS_REVIEW";
};

export function decideLegibility(
  targetPx: number,
  ingredientPx: number,
  pixelUncertainty = 0.5,
): LegibilityVerdict {
  if (targetPx <= 0 || ingredientPx <= 0) throw new Error("Heights must be positive");
  const ratio = targetPx / ingredientPx;
  const lower = (targetPx - pixelUncertainty) / (ingredientPx + pixelUncertainty);
  const upper = (targetPx + pixelUncertainty) / (ingredientPx - pixelUncertainty > 0 ? ingredientPx - pixelUncertainty : 0.01);
  const status = lower >= 1 ? "PASS" : upper < 1 ? "FAIL" : "NEEDS_REVIEW";
  return { ratio, lower, upper, status };
}

/**
 * Package level: a declaration may appear on both panels. The rule is satisfied if the largest
 * occurrence is big enough. A smaller duplicate on the back panel is not a violation.
 */
export function decidePackageLegibility(
  occurrencesPx: number[],
  ingredientPx: number,
  pixelUncertainty = 0.5,
): LegibilityVerdict & { usedPx: number } {
  if (!occurrencesPx.length) throw new Error("No occurrences supplied");
  const usedPx = Math.max(...occurrencesPx);
  return { ...decideLegibility(usedPx, ingredientPx, pixelUncertainty), usedPx };
}
