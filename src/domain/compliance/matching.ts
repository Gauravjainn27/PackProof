import { normalizeIngredient, similarity } from "./normalize";
import { parseQuantity } from "./quantity";

export type MasterProduct = {
  product_code: string;
  product_name: string;
  variant: string;
  net_quantity: string;
  ingredients_in_order: string[];
};

export type ExtractedIdentity = {
  productName?: string | null;
  variant?: string | null;
  ingredients?: string[];
  netQuantityTexts?: string[];
};

export type MatchCandidate = { product_code: string; score: number; parts: Record<string, number> };
export type MatchResult = {
  status: "MATCHED" | "AMBIGUOUS" | "UNMATCHED";
  best: MatchCandidate | null;
  ranked: MatchCandidate[];
};

const WEIGHTS = { name: 0.5, variant: 0.2, ingredients: 0.2, quantity: 0.1 };

function ingredientOverlap(observed: string[] | undefined, expected: string[]): number {
  if (!observed?.length) return 0;
  const exp = expected.map(normalizeIngredient);
  // each observed ingredient scores its best fuzzy similarity to any master ingredient
  const total = observed.reduce((sum, o) => {
    const best = Math.max(...exp.map((e) => similarity(o, e)));
    return sum + (best >= 0.8 ? best : 0);
  }, 0);
  return total / Math.max(exp.length, observed.length);
}

function quantityScore(texts: string[] | undefined, master: string): number {
  const m = parseQuantity(master);
  if (!m || !texts?.length) return 0;
  return texts.some((t) => {
    const q = parseQuantity(t);
    return q && q.family === m.family && Math.abs(q.baseAmount - m.baseAmount) < 1e-9;
  }) ? 1 : 0;
}

/**
 * Suggests which master row an artwork belongs to. This is a heuristic, not an identity proof:
 * ambiguous or weak matches go to a human. Spelling mistakes in the artwork must still match.
 */
export function matchProduct(
  identity: ExtractedIdentity,
  products: MasterProduct[],
  opts = { minScore: 0.55, minMargin: 0.08 },
): MatchResult {
  const ranked = products
    .map((p) => {
      const parts = {
        name: identity.productName ? similarity(identity.productName, p.product_name) : 0,
        variant: identity.variant ? similarity(identity.variant, p.variant) : 0,
        ingredients: ingredientOverlap(identity.ingredients, p.ingredients_in_order),
        quantity: quantityScore(identity.netQuantityTexts, p.net_quantity),
      };
      const score =
        parts.name * WEIGHTS.name + parts.variant * WEIGHTS.variant +
        parts.ingredients * WEIGHTS.ingredients + parts.quantity * WEIGHTS.quantity;
      return { product_code: p.product_code, score, parts };
    })
    .sort((a, b) => b.score - a.score);

  const best = ranked[0] ?? null;
  if (!best || best.score < opts.minScore) return { status: "UNMATCHED", best: null, ranked };
  const second = ranked[1];
  if (second && best.score - second.score < opts.minMargin) return { status: "AMBIGUOUS", best, ranked };
  return { status: "MATCHED", best, ranked };
}
