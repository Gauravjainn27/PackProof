import { it, expect } from "vitest";
import { samples } from "../scripts/pack-input";
import { inspect } from "../src/domain/compliance/inspect";
import {
  missingFields,
  ruleNames,
  rowsFor,
} from "../src/domain/compliance/report";
import { checkSubmission } from "../src/domain/compliance/submission";
import { toCheckResultsCsv } from "../src/domain/compliance/csv";
import type { Extraction } from "../src/services/vision/schema";
const pack = samples();
// Independent regression expectations from reading the supplied images. These are never imported by app code.
const expected: Record<string, [string, string[]]> = {
  A01: ["P1", []],
  A02: ["P2", ["MRP_MISMATCH"]],
  A02_v2: ["P2", []],
  A03: ["P3", ["MISSING_NET_QUANTITY"]],
  A04: ["P7", ["MEDICAL_CLAIM", "ABSOLUTE_CLAIM"]],
  A05: ["P8", ["MISSING_INGREDIENT"]],
  A06: ["P4", ["MISSING_BATCH_NO", "MISSING_EXPIRY"]],
  A07: ["P3", ["NAME_SPELLING", "INGREDIENT_SPELLING", "HEADING_SPELLING"]],
  A08: ["P6", []],
  A09: ["P2", ["QUANTITY_UNIT"]],
  A10: [
    "P5",
    [
      "MISSING_MANUFACTURER_NAME_ADDRESS",
      "MISSING_MANUFACTURING_LICENCE",
      "MISSING_CUSTOMER_CARE",
    ],
  ],
  A11: ["P1", ["MISSING_TAX_PHRASE", "MRP_TOO_SMALL"]],
  A12: ["P8", []],
};
for (const { artwork, p, e, image } of pack)
  it(
    "Checks " + artwork + " from visual transcript and original pixels",
    async () => {
      const r = await inspect(e, p, image, missingFields(e));
      const [sku, kinds] = expected[artwork];
      expect(r.product).toBe(sku);
      expect(r.checks).toHaveLength(17);
      expect(r.findings.map((f) => f.kind).sort()).toEqual([...kinds].sort());
      expect(r.overall).toBe(
        kinds.length ? "ISSUES_FOUND" : "NO_AUTOMATED_ISSUES",
      );
      for (const f of r.findings) {
        expect(f.status).toBe("FAIL");
        expect(f.rules.length).toBeGreaterThan(0);
        expect(f.rules.every((x) => x in ruleNames)).toBe(true);
      }
      if (artwork === "A09")
        expect(r.findings[0].evidence.map((x) => x.panel)).toEqual([
          "FRONT",
          "BACK",
        ]);
      if (artwork === "A11" || artwork === "A01") {
        expect(r.measurements.reference).toBe(10);
        expect(r.measurements.targets[0].heights).toEqual([
          artwork === "A11" ? 4 : 11,
        ]);
      }
    },
  );
it("checks all images, excludes v2 from the numbered CSV", async () => {
  const rows = [];
  for (const { artwork, p, e, image } of pack)
    if (artwork !== "A02_v2")
      rows.push(
        ...rowsFor(artwork, await inspect(e, p, image, missingFields(e))),
      );
  expect(rows).toHaveLength(19);
  expect(checkSubmission(toCheckResultsCsv(rows))).toEqual([]);
});
const base = pack.find((o) => o.artwork === "A01")!;
async function edit(fn: (e: Extraction) => void) {
  const e = structuredClone(base.e);
  fn(e);
  return inspect(e, base.p, base.image);
}
it("does not hard fail a model miss or invent a box", async () => {
  const s = pack.find((a) => a.artwork === "A03")!;
  const r = await inspect(s.e, s.p, s.image);
  expect(r.overall).toBe("NEEDS_REVIEW");
  expect(r.findings[0].evidence).toEqual([]);
  expect(r.checks.find((x) => x.code === "2.1")?.status).toBe("SKIPPED");
  await expect(inspect(s.e, s.p, s.image, ["mrp"])).rejects.toThrow(
    "Invalid absence",
  );
});
it("marks low confidence and unreadable fields without inventing absences", async () => {
  const r = await edit((e) => {
    e.mrp.status = "UNREADABLE";
    e.product_name.confidence = "LOW";
  });
  expect(r.overall).toBe("NEEDS_REVIEW");
  expect(r.findings.map((x) => x.kind)).toEqual([
    "UNCERTAIN_PRODUCT_NAME",
    "UNCERTAIN_MRP",
  ]);
});
it("checks dates, batch, manufacturer, licence, contact, caution and directions independently", async () => {
  const r = await edit((e) => {
    e.manufacturing_date.occurrences[0].text = "13/2026";
    e.expiry.occurrences[0].text = "2028";
    e.batch_no.occurrences[0].text = "Lot 0002";
    e.manufacturer_name_address.occurrences[0].text = "Example Works 4000";
    e.manufacturing_licence.occurrences[0].text = "Licence";
    e.customer_care.occurrences[0].text = "email us";
    e.cautions.occurrences[0].text = "Caution";
    e.directions_for_use.occurrences[0].text = "Directions";
  });
  expect(r.findings.map((f) => f.rules[0])).toEqual([
    "1.5",
    "1.6",
    "1.7",
    "1.8",
    "1.9",
    "1.10",
    "1.12",
    "1.12",
  ]);
});
it("applies the approved-claim exception only to medical terms, routes paraphrases to review", async () => {
  const e = structuredClone(base.e);
  e.claims.forEach(
    (c, i) =>
      (c.text = [
        "Leaves skin looking radiant",
        "Clinically proven",
        "Guaranteed",
      ][i]),
  );
  const r = await inspect(
    e,
    {
      ...base.p,
      approved_claims: ["Boosts radiance", "Clinically proven", "Guaranteed"],
    },
    base.image,
  );
  expect(r.findings.map((f) => f.rules)).toEqual([["3.1"], ["3.3"]]);
  expect(r.findings[0].status).toBe("NEEDS_REVIEW");
});
it("preserves mismatched back quantity and wrong tax panel even with valid front declarations", async () => {
  const r = await edit((e) => {
    e.tax_phrase.occurrences[0].panel = "FRONT";
    e.net_quantity.occurrences[1].text = "20 ml";
  });
  expect(r.findings.map((f) => f.kind)).toEqual([
    "QUANTITY_MISMATCH",
    "TAX_POSITION",
  ]);
  expect(r.findings[0].evidence[0].panel).toBe("BACK");
});
it("keeps ingredient order and flags an inversion once", async () => {
  const r = await edit((e) => {
    const a = e.ingredients_block.items_in_printed_order;
    [a[0], a[1]] = [a[1], a[0]];
  });
  expect(r.findings.map((f) => f.kind)).toEqual(["INGREDIENT_ORDER"]);
});
it("does not guess if a model box contains blank pixels", async () => {
  const r = await edit((e) => {
    e.mrp.occurrences[0].box_2d = [10, 100, 20, 150];
  });
  expect(r.overall).toBe("NEEDS_REVIEW");
  expect(r.findings[0].rules).toEqual(["2.1"]);
});
it("the same extraction is reevaluated against a changed master", async () => {
  const r = await inspect(base.e, { ...base.p, mrp_paise: 64901 }, base.image);
  expect(r.findings[0].detail).toContain("649.01");
});
it("measures visible ink even if the tiny price cannot be read", async () => {
  const s = pack.find((x) => x.artwork === "A11")!;
  const e = structuredClone(s.e);
  e.mrp.status = "UNREADABLE";
  e.mrp.occurrences[0].text = "";
  const r = await inspect(e, s.p, s.image);
  expect(r.findings.map((f) => f.kind)).toContain("MRP_TOO_SMALL");
  expect(r.findings.map((f) => f.kind)).toContain("UNCERTAIN_MRP");
  expect(r.findings.map((f) => f.kind)).not.toContain("MISSING_MRP");
});
