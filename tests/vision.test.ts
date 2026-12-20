import { describe, it, expect } from "vitest";
import { ExtractionSchema, extractionJsonSchema, toNormalisedBox, toPixelBox } from "../src/services/vision/schema";
import { cacheKey } from "../src/services/vision/gemini";

const field = (status: "PRESENT" | "NOT_FOUND" | "UNREADABLE", text?: string) => ({
  status, confidence: "HIGH" as const,
  occurrences: text ? [{ text, panel: "BACK" as const, box_2d: [100, 100, 150, 300] as [number, number, number, number] }] : [],
});

const sample = {
  panels_seen: ["FRONT", "BACK"],
  product_name: field("PRESENT", "10% Niacinamde Face Serum"),
  variant: field("PRESENT", "with Zinc"),
  net_quantity: field("PRESENT", "30 ml"),
  mrp: field("PRESENT", "MRP Rs 599"),
  tax_phrase: field("PRESENT", "Inclusive of all taxes"),
  batch_no: field("NOT_FOUND"),
  manufacturing_date: field("PRESENT", "Mfg: 08/2026"),
  expiry: field("UNREADABLE"),
  manufacturer_name_address: field("PRESENT", "Mfd by X Pvt Ltd, Mumbai 400001"),
  manufacturing_licence: field("PRESENT", "Lic No. M/123"),
  marketed_by: field("NOT_FOUND"),
  customer_care: field("PRESENT", "care@example.com"),
  directions_for_use: field("PRESENT", "Apply 2-3 drops"),
  cautions: field("PRESENT", "For external use only"),
  section_headings: [{ text: "DIRECTONS", panel: "BACK", box_2d: [10, 10, 20, 100] }],
  ingredients_block: { status: "PRESENT", confidence: "HIGH", box_2d: [300, 50, 500, 400], items_in_printed_order: ["Aqua", "Niacinamde"] },
  claims: [],
  notes: "",
};

describe("extraction schema", () => {
  it("accepts a well formed extraction, keeping spelling mistakes and statuses", () => {
    const r = ExtractionSchema.safeParse(sample);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.batch_no.status).toBe("NOT_FOUND");
      expect(r.data.expiry.status).toBe("UNREADABLE");
      expect(r.data.section_headings[0].text).toBe("DIRECTONS");
    }
  });
  it("rejects invented statuses and malformed boxes", () => {
    expect(ExtractionSchema.safeParse({ ...sample, batch_no: { ...field("PRESENT"), status: "MISSING" } }).success).toBe(false);
    expect(ExtractionSchema.safeParse({ ...sample, mrp: field("PRESENT", "x").occurrences && { status: "PRESENT", confidence: "HIGH", occurrences: [{ text: "x", panel: "BACK", box_2d: [1, 2] }] } }).success).toBe(false);
  });
  it("emits a JSON Schema with extraction fields", () => {
    const js = extractionJsonSchema() as any;
    expect(js.type).toBe("object");
    expect(js.properties.batch_no).toBeTruthy();
  });
});

describe("box conversion", () => {
  it("converts [ymin,xmin,ymax,xmax]/1000 to normalised x,y,w,h", () => {
    const b = toNormalisedBox([100, 200, 300, 600]);
    expect(b.x).toBeCloseTo(0.2); expect(b.y).toBeCloseTo(0.1);
    expect(b.width).toBeCloseTo(0.4); expect(b.height).toBeCloseTo(0.2);
  });
  it("converts to pixel crops for a 1204 x 956 image", () => {
    const p = toPixelBox([100, 200, 300, 600], 1204, 956);
    expect(p.left).toBe(240);
    expect(p.top).toBe(95);
    expect(p.width).toBeGreaterThan(480);
  });
});

describe("cache key", () => {
  it("changes when any version part changes", () => {
    const base = { provider: "google" as const, modelId: "m", promptVersion: "p1", schemaVersion: "s1", preprocessVersion: "o1" };
    const a = cacheKey("abc", base);
    expect(cacheKey("abc", { ...base, promptVersion: "p2" })).not.toBe(a);
    expect(cacheKey("abc", { ...base, modelId: "m2" })).not.toBe(a);
    expect(cacheKey("abd", base)).not.toBe(a);
  });
});

it("requires a readable value and valid ordered coordinates for PRESENT", () => {
  expect(ExtractionSchema.safeParse({...sample, mrp:field("PRESENT")}).success).toBe(false);
  for (const box_2d of [[0,0,1001,1000],[800,10,100,20],[10,1,20,1]]) {
    expect(ExtractionSchema.safeParse({...sample, section_headings:[{text:"Heading",panel:"BACK",box_2d}]}).success).toBe(false);
  }
  const schema = extractionJsonSchema() as any;
  const box = schema.properties.mrp.properties.occurrences.items.properties.box_2d;
  expect(box.items.type).toBe("number");
  expect(box.minItems).toBe(4);
});
