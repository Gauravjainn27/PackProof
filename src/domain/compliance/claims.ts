import { normalizeText } from "./normalize";

/** Exactly the words in rules.md. Do not add words that the rule sheet does not list. */
export const MEDICAL_TERMS = [
  "cure", "cures", "treat", "treatment", "heal", "prevent", "disease", "medicine", "clinically proven",
];
export const ABSOLUTE_TERMS = ["100%", "guaranteed", "permanent", "instant results", "miracle"];

function hits(textNorm: string, terms: string[]): string[] {
  return terms.filter((t) => {
    const n = normalizeText(t);
    // 100% survives normalisation; other terms need word boundaries so "treat" does not match "street"
    return new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(textNorm);
  });
}

export type ClaimVerdict = {
  claim: string;
  rule32: string[];            // medical or therapeutic words found
  rule33: string[];            // absolute or guarantee words found
  approval: "EXACT" | "NOT_LISTED";
  /** FAIL when 3.2 or 3.3 fired. NEEDS_SEMANTIC_CHECK when it is clean but not an exact approved claim. */
  verdict: "PASS" | "FAIL" | "NEEDS_SEMANTIC_CHECK";
  ruleCodes: string[];
};

export function evaluateClaim(claim: string, approvedClaims: string[]): ClaimVerdict {
  const norm = normalizeText(claim).replace(/(\d)\s+%/g, "$1%");
  const approvedNorm = approvedClaims.map(normalizeText);
  const exact = approvedNorm.includes(norm);

  // Rule 3.2 allows a listed term only if the product master approves it ("unless listed as approved").
  const medical = exact ? [] : hits(norm, MEDICAL_TERMS);
  const absolute = hits(norm, ABSOLUTE_TERMS);

  const ruleCodes: string[] = [];
  if (medical.length) ruleCodes.push("3.2");
  if (absolute.length) ruleCodes.push("3.3");
  if (!exact && (medical.length || absolute.length)) ruleCodes.push("3.1");

  let verdict: ClaimVerdict["verdict"];
  if (medical.length || absolute.length) verdict = "FAIL";
  else verdict = exact ? "PASS" : "NEEDS_SEMANTIC_CHECK";

  return { claim, rule32: medical, rule33: absolute, approval: exact ? "EXACT" : "NOT_LISTED", verdict, ruleCodes };
}
