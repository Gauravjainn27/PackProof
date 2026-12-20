import { expect, it } from "vitest";
import { hasTaxPhrase } from "../src/domain/compliance/mrp";
import { inspect } from "../src/domain/compliance/inspect";
import { samples } from "../scripts/pack-input";

it("rejects a matching substring inside another word", () => {
  expect(hasTaxPhrase("noninclusive of all taxes")).toBe(false);
  expect(hasTaxPhrase("Inclusive of all taxesExtra")).toBe(false);
  expect(hasTaxPhrase("(INCLUSIVE  of\nall taxes).")).toBe(true);
});
it("carries the new wording failure into the report", async () => {
  const { e, p, image } = samples().find(x => x.artwork === "A01")!;
  const copy = structuredClone(e);
  copy.tax_phrase.occurrences[0].text = "Inclusive of all taxesExtra";
  const report = await inspect(copy, p, image);
  expect(report.findings).toMatchObject([
    { kind: "TAX_WORDING", rules: ["1.4"], status: "FAIL" },
  ]);
});
