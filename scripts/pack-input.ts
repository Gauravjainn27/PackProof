import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import Papa from "papaparse";
import {
  ExtractionSchema,
  type Extraction,
} from "../src/services/vision/schema";
import { productLines } from "../src/domain/compliance/printed-labels";
import { matchProduct } from "../src/domain/compliance/matching";
import { parseMrpPaise } from "../src/domain/compliance/mrp";
import type { Product } from "../src/lib/access";
const root = "tests/fixtures/";
const split = (s: string) => s.split(";").map((x) => x.trim());
export const products: Product[] = Papa.parse<Record<string, string>>(
  readFileSync(root + "product_master.csv", "utf8"),
  { header: true, skipEmptyLines: true },
).data.map((r) => ({
  id: r.product_code,
  product_code: r.product_code,
  product_name: r.product_name,
  variant: r.variant,
  net_quantity: r.net_quantity,
  mrp_paise: parseMrpPaise("Rs " + r.mrp_inr)!,
  ingredients_in_order: split(r.ingredients_in_order),
  approved_claims: split(r.approved_claims),
}));
export function productFor(e: Extraction) {
  const match = matchProduct(
    {
      productName: productLines(e)[0]?.text,
      variant: e.variant.occurrences[0]?.text,
      ingredients: e.ingredients_block.items_in_printed_order,
      netQuantityTexts: e.net_quantity.occurrences.map((o) => o.text),
    },
    products,
  );
  const p = products.find((p) => p.product_code === match.best?.product_code);
  if (!p || match.status !== "MATCHED")
    throw Error("Confirm the intended product before checking");
  return p;
}
export function samples() {
  const inputs = readdirSync(root + "observations")
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(root + "observations/" + f, "utf8")));
  const pack = readdirSync(root + "artworks")
    .filter((f) => /\.png$/i.test(f))
    .sort()
    .map((file) => {
      const image = readFileSync(root + "artworks/" + file);
      const sha = createHash("sha256").update(image).digest("hex");
      const item = inputs.find((r) => r.sha256 === sha);
      if (!item || item.source !== "VISUAL_TRANSCRIPTION")
        throw Error("Original bytes do not match fixture for " + file);
      const e = ExtractionSchema.parse(item.extraction);
      return { artwork: String(item.artwork), sha, image, e, p: productFor(e) };
    });
  if (
    pack.length !== 13 ||
    new Set(pack.map((x) => x.artwork)).size !== 13 ||
    !pack.some((x) => x.artwork === "A02_v2")
  )
    throw Error("Expected 13 original images");
  return pack;
}
