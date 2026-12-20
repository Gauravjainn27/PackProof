import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import Papa from "papaparse";
import { parseQuantity, compareNetQuantity } from "../src/domain/compliance/quantity";
import { parseMrpPaise, compareMrp, isNextTo, hasTaxPhrase } from "../src/domain/compliance/mrp";
import { checkIngredients } from "../src/domain/compliance/ingredients";
import { evaluateClaim } from "../src/domain/compliance/claims";
import { decideLegibility, decidePackageLegibility } from "../src/domain/compliance/legibility";
import { matchProduct, type MasterProduct } from "../src/domain/compliance/matching";
import { toCheckResultsCsv } from "../src/domain/compliance/csv";

const rows = Papa.parse<Record<string, string>>(
  readFileSync(new URL("./fixtures/product_master.csv", import.meta.url), "utf8"),
  { header: true, skipEmptyLines: true },
).data;

const master = rows.map((r) => ({
  product_code: r.product_code.trim(),
  product_name: r.product_name.trim(),
  variant: r.variant.trim(),
  net_quantity: r.net_quantity.trim(),
  mrp_paise: Math.round(Number(r.mrp_inr) * 100),
  ingredients_in_order: r.ingredients_in_order.split(";").map((s) => s.trim()),
  approved_claims: r.approved_claims.split(";").map((s) => s.trim()),
}));
const P = (code: string) => master.find((p) => p.product_code === code)!;

describe("product master import", () => {
  it("has the eight products with ordered ingredients", () => {
    expect(master).toHaveLength(8);
    expect(P("P3").ingredients_in_order[1]).toBe("Niacinamide");
    expect(P("P2").mrp_paise).toBe(44900);
  });
});

describe("rule 1.2 net quantity", () => {
  it("parses common spellings", () => {
    expect(parseQuantity("30ML")?.baseAmount).toBe(30);
    expect(parseQuantity("Net Qty: 200 g")).toMatchObject({ amount: 200, unit: "g", family: "mass" });
    expect(parseQuantity("0.2 L")?.baseAmount).toBeCloseTo(200);
    expect(parseQuantity("no quantity here")).toBeNull();
  });
  it("A09: 200 g against a 200 ml master fails on the unit family", () => {
    const v = compareNetQuantity("Net Qty: 200 g", P("P2").net_quantity);
    expect(v).toMatchObject({ status: "FAIL", reason: "UNIT_FAMILY", expected: "200 ml", actual: "200 g" });
  });
  it("accepts the master unit and flags a different printed unit", () => {
    expect(compareNetQuantity("200 ml", "200 ml").status).toBe("PASS");
    expect(compareNetQuantity("0.2 L", "200 ml")).toMatchObject({ status: "FAIL", reason: "UNIT" });
  });
  it("fails a wrong value, and reports unreadable text as unreadable not missing", () => {
    expect(compareNetQuantity("20 ml", "200 ml")).toMatchObject({ status: "FAIL", reason: "VALUE" });
    expect(compareNetQuantity("??", "200 ml").status).toBe("UNREADABLE");
  });
});

describe("rule 1.3 MRP and 1.4 tax phrase", () => {
  it("parses prices to integer paise", () => {
    expect(parseMrpPaise("MRP Rs 449")).toBe(44900);
    expect(parseMrpPaise("MRP: Rs. 449.00")).toBe(44900);
    expect(parseMrpPaise("MRP ₹449/-")).toBe(44900);
    expect(parseMrpPaise("Rs 1,299.5")).toBe(129950);
    expect(parseMrpPaise("MRP 449")).toBe(44900);
    expect(parseMrpPaise("no price")).toBeNull();
  });
  it("A02: Rs 499 against a Rs 449 master fails; the corrected v2 passes", () => {
    expect(compareMrp("MRP Rs 499", P("P2").mrp_paise)).toEqual({ status: "FAIL", expected: "Rs 449", actual: "Rs 499" });
    expect(compareMrp("MRP Rs 449", P("P2").mrp_paise).status).toBe("PASS");
  });
  it("needs the exact tax words, next to the MRP", () => {
    expect(hasTaxPhrase("(Inclusive of all taxes)")).toBe(true);
    expect(hasTaxPhrase("incl. taxes")).toBe(false);
    const mrp = { x: 0.1, y: 0.8, width: 0.2, height: 0.04 };
    expect(isNextTo(mrp, { x: 0.1, y: 0.85, width: 0.25, height: 0.03 })).toBe(true);
    expect(isNextTo(mrp, { x: 0.6, y: 0.1, width: 0.25, height: 0.03 })).toBe(false);
  });
});

describe("rule 1.11 ingredients", () => {
  const p3 = P("P3").ingredients_in_order;
  const p8 = P("P8").ingredients_in_order;

  it("passes a clean list, ignoring case and punctuation", () => {
    expect(checkIngredients(p3, p3.map((s) => s.toUpperCase())).ok).toBe(true);
    expect(checkIngredients(p3, p3.map((s) => ` ${s}. `)).ok).toBe(true);
  });
  it("A07: Niacinamde is one likely typo, not a missing plus an extra", () => {
    const seen = p3.map((s) => (s === "Niacinamide" ? "Niacinamde" : s));
    const r = checkIngredients(p3, seen);
    expect(r.issues).toEqual([{ type: "TYPO", expected: "Niacinamide", observed: "Niacinamde", distance: 1 }]);
  });
  it("A05: a missing Ascorbyl Glucoside is exactly one MISSING", () => {
    const seen = p8.filter((s) => s !== "Ascorbyl Glucoside");
    const r = checkIngredients(p8, seen);
    expect(r.issues).toEqual([{ type: "MISSING", expected: "Ascorbyl Glucoside" }]);
  });
  it("flags extras and wrong order, and never sorts", () => {
    expect(checkIngredients(p8, [...p8, "Fragrance"]).issues).toEqual([{ type: "EXTRA", observed: "Fragrance" }]);
    const swapped = [...p8];
    [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
    const r = checkIngredients(p8, swapped);
    expect(r.ok).toBe(false);
    expect(r.issues.every((i) => i.type === "OUT_OF_ORDER")).toBe(true);
  });
  it("does not treat a different chemical as a typo", () => {
    const seen = p3.map((s) => (s === "Glycerin" ? "Glycerol" : s));
    const r = checkIngredients(p3, seen);
    expect(r.issues.map((i) => i.type).sort()).toEqual(["EXTRA", "MISSING"]);
  });
});

describe("claims 3.1 to 3.3", () => {
  const approved = P("P7").approved_claims;
  it("A04: 'Cures hair fall in 2 weeks' hits 3.2 and is unapproved", () => {
    const v = evaluateClaim("Cures hair fall in 2 weeks", approved);
    expect(v.verdict).toBe("FAIL");
    expect(v.rule32).toEqual(["cures"]);
    expect(v.ruleCodes).toEqual(["3.2", "3.1"]);
  });
  it("A04: '100% guaranteed results' hits 3.3 as one finding with both words", () => {
    const v = evaluateClaim("100% guaranteed results", approved);
    expect(v.rule33.sort()).toEqual(["100%", "guaranteed"]);
    expect(v.ruleCodes).toEqual(["3.3", "3.1"]);
  });
  it("passes an approved claim exactly as listed", () => {
    expect(evaluateClaim("Strengthens hair", approved).verdict).toBe("PASS");
  });
  it("sends a clean but unlisted claim to the semantic check, not to FAIL", () => {
    expect(evaluateClaim("Makes hair feel stronger", approved).verdict).toBe("NEEDS_SEMANTIC_CHECK");
  });
  it("uses word boundaries", () => {
    expect(evaluateClaim("Street style shine", approved).rule32).toEqual([]);
  });
  it("allows 'clinically proven' only when the master approves it", () => {
    expect(evaluateClaim("Clinically proven results", approved).rule32).toEqual(["clinically proven"]);
    expect(evaluateClaim("Clinically proven results", [...approved, "Clinically proven results"]).rule32).toEqual([]);
  });
});

describe("rule 2.1 legibility bands (numbers measured on the supplied artworks)", () => {
  it("clean A01: MRP digits 11 px against 9.5 px ingredients passes", () => {
    expect(decideLegibility(11, 9.5).status).toBe("PASS");
  });
  it("A11: MRP at 4 px fails clearly", () => {
    expect(decideLegibility(4, 9.5).status).toBe("FAIL");
  });
  it("an ambiguous measurement goes to review, not to FAIL", () => {
    expect(decideLegibility(9, 9.5).status).toBe("NEEDS_REVIEW");
  });
  it("package level: the large front quantity saves the small back duplicate", () => {
    const v = decidePackageLegibility([8, 14.5], 9.5);
    expect(v.status).toBe("PASS");
    expect(v.usedPx).toBe(14.5);
  });
});

describe("product matching survives misspellings", () => {
  const products = master as unknown as MasterProduct[];
  it("A07 style: misspelled name and ingredient still match P3", () => {
    const r = matchProduct({
      productName: "10% Niacinamde Face Serum",
      variant: "with Zinc",
      ingredients: P("P3").ingredients_in_order.map((s) => (s === "Niacinamide" ? "Niacinamde" : s)),
      netQuantityTexts: ["30 ml"],
    }, products);
    expect(r.status).toBe("MATCHED");
    expect(r.best?.product_code).toBe("P3");
  });
  it("tells the two rosemary products apart", () => {
    const oil = matchProduct({ productName: "Rosemary Hair Growth Oil", variant: "with Biotin & Castor Oil",
      ingredients: P("P2").ingredients_in_order, netQuantityTexts: ["200 g"] }, products);
    expect(oil.best?.product_code).toBe("P2");
    const shampoo = matchProduct({ productName: "Rosemary Anti Hair Fall Shampoo", variant: "with Biotin",
      ingredients: P("P7").ingredients_in_order, netQuantityTexts: ["200 ml"] }, products);
    expect(shampoo.best?.product_code).toBe("P7");
  });
  it("an unknown product is UNMATCHED, never forced onto the closest row", () => {
    const r = matchProduct({ productName: "Charcoal Lip Balm", variant: "mint", ingredients: ["Beeswax"], netQuantityTexts: ["5 g"] }, products);
    expect(r.status).toBe("UNMATCHED");
  });
  it("an empty extraction is UNMATCHED", () => {
    expect(matchProduct({}, products).status).toBe("UNMATCHED");
  });
});

describe("check_results.csv", () => {
  it("has the exact header, sorted rows and quoted commas", () => {
    const csv = toCheckResultsCsv([
      { artwork: "A09", error_type: "NET_QUANTITY_UNIT_MISMATCH", detail: "Rule 1.2: both panels show 200 g, master says 200 ml" },
      { artwork: "A01", error_type: "NONE", detail: "No automated issues found" },
    ]);
    expect(csv.split("\n")[0]).toBe("artwork,error_type,detail");
    expect(csv.split("\n")[1].startsWith("A01,NONE")).toBe(true);
    expect(csv).toContain('A09,NET_QUANTITY_UNIT_MISMATCH,"Rule 1.2: both panels show 200 g, master says 200 ml"');
  });
  it("neutralises spreadsheet formulas", () => {
    expect(toCheckResultsCsv([{ artwork: "A99", error_type: "X", detail: "=HYPERLINK(\"http://x\")" }]))
      .toContain("'=HYPERLINK");
  });
  it("is deterministic regardless of input order", () => {
    const a = { artwork: "A02", error_type: "MRP_MISMATCH", detail: "d" };
    const b = { artwork: "A01", error_type: "NONE", detail: "d" };
    expect(toCheckResultsCsv([a, b])).toBe(toCheckResultsCsv([b, a]));
  });
});

it("avoids treating malformed prices as a valid match", () => {
  expect(parseMrpPaise("MRP Rs 449.009")).toBeNull();
  expect(parseMrpPaise("MRP Rs 44,9")).toBeNull();
});
it("keeps medical exceptions specific to the entire approved wording", () => {
  expect(evaluateClaim("Clinically proven cure",["Clinically proven shine"]).rule32).toContain("clinically proven");
  expect(evaluateClaim("100 % natural",[]).rule33).toContain("100%");
  expect(evaluateClaim("SPF 50 PA+",["SPF 50 PA++++"]).approval).toBe("NOT_LISTED");
});
