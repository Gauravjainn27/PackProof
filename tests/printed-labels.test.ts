import { it, expect } from "vitest";
import { productFor, samples } from "../scripts/pack-input";
import { inspect } from "../src/domain/compliance/inspect";
import { prefixChecks, productLines } from "../src/domain/compliance/printed-labels";
const pack = samples();
const sample = (id: string) => {
  const row = pack.find(r => r.artwork === id)!;
  return { ...row, e: structuredClone(row.e) };
};

it("replays the observed A07 text changes without treating the logo as the title", async () => {
  // Reconstructed changes to the reference transcript. No live model boxes supplied.
  const { e, p, image } = sample("A07");
  e.product_name.occurrences.unshift({text:"PILGRIM",panel:"FRONT",box_2d:[70,50,100,200]});
  e.mrp.occurrences[0].text="Rs 549.00";
  e.ingredients_block.items_in_printed_order[6]="Phenoxyethanol.";
  const original = structuredClone(e);
  expect(productFor(e).product_code).toBe("P3");
  const report = await inspect(e, p, image);
  expect(report.findings.filter(f=>f.status==="FAIL").map(f=>f.kind)).toEqual([
    "NAME_SPELLING","INGREDIENT_SPELLING","HEADING_SPELLING"]);
  expect(report.findings.filter(f=>f.status==="NEEDS_REVIEW").map(f=>f.kind)).toEqual(["MRP_FORMAT"]);
  expect(e).toEqual(original);
});

it("never hides conflicting names or treats a single logo as a correct name", async () => {
  const {e, p, image}=sample("A01");
  const title = e.product_name.occurrences[0];
  e.product_name.occurrences.push({...title,text:"Different Serum"});
  expect(productLines(e)).toHaveLength(2);
  e.product_name.occurrences=[{...title,text:"PILGRIM"}];
  expect((await inspect(e,p,image)).findings.map(f=>f.kind)).toContain("NAME_MISMATCH");
});

it("checking printed prefixes never clears a price mismatch", async () => {
  const {e,p,image}=sample("A02");
  e.mrp.occurrences[0].text="Rs 499.00";
  const report = await inspect(e,p,image,[],["mrp"]);
  expect(report.findings[0]).toMatchObject({status:"FAIL",kind:"MRP_MISMATCH"});
});

it("requires an explicit visual check of each omitted prefix and records it", async () => {
  const {e,p,image}=sample("A02_v2");
  e.mrp.occurrences[0].text="Rs 449.00";
  e.batch_no.occurrences[0].text="AB123";
  e.expiry.occurrences[0].text="10/2028";
  const all = prefixChecks(e);
  expect(all).toEqual(["mrp","batch_no","expiry"]);
  expect((await inspect(e,p,image)).overall).toBe("NEEDS_REVIEW");
  expect((await inspect(e,p,image,[],["mrp"])).overall).toBe("NEEDS_REVIEW");
  const report=await inspect(e,p,image,[],all);
  expect(report.verifiedPrefixes).toEqual(all);
  expect(report.overall).toBe("NO_AUTOMATED_ISSUES");
});

it("rejects duplicate and irrelevant confirmations and won't waive invalid dates", async () => {
  const {e,p,image}=sample("A01");
  e.expiry.occurrences[0].text="13/2028";
  await expect(inspect(e,p,image,[],["expiry"])).rejects.toThrow("Invalid label");
  e.mrp.occurrences[0].text="Rs 649";
  await expect(inspect(e,p,image,[],["mrp","mrp"])).rejects.toThrow("Invalid label");
  e.mrp.confidence="LOW";
  expect(prefixChecks(e)).toEqual([]);
  e.mrp.confidence="HIGH";
  e.mrp.occurrences.push({...e.mrp.occurrences[0]});
  expect(prefixChecks(e)).toEqual([]);
});
