import { z } from "zod";

/** Bump when the shape changes. It is part of the extraction cache key. */
export const SCHEMA_VERSION = process.env.EXTRACTION_SCHEMA_VERSION || "schema-v2";

/**
 * Gemini returns boxes as [ymin, xmin, ymax, xmax] on a 0..1000 grid. We keep that native
 * format in the stored extraction (it is what the model is best at) and convert on use.
 */
const Box2d = z.array(z.number().min(0).max(1000)).length(4)
  .refine(([y,x,b,r]) => y < b && x < r, "Empty or reversed box")
  .transform(a => a as [number, number, number, number]);

const Panel = z.enum(["FRONT", "BACK", "SIDE", "UNKNOWN"]);
const Status = z.enum(["PRESENT", "NOT_FOUND", "UNREADABLE"]);
const Confidence = z.enum(["HIGH", "MEDIUM", "LOW"]);

/** One place where something was seen. A field can have several (front and back panels). */
export const Occurrence = z.object({
  text: z.string().describe("Exactly as printed, including spelling mistakes"),
  panel: Panel,
  box_2d: Box2d,
});

/** NOT_FOUND means you looked and it is not on the pack. UNREADABLE means something is there but too small or blurred to read. */
export const FieldSchema = z.object({
  status: Status,
  confidence: Confidence,
  occurrences: z.array(Occurrence),
}).refine(f => f.status !== "PRESENT" || (f.occurrences.length > 0 && f.occurrences.every(o => o.text.trim().length > 0)), "Visible text required")
  .refine(f => f.status !== "NOT_FOUND" || f.occurrences.length === 0, "Missing field cannot have occurrences");

export const ExtractionSchema = z.object({
  panels_seen: z.array(Panel),
  product_name: FieldSchema,
  variant: FieldSchema,
  net_quantity: FieldSchema,
  mrp: FieldSchema,
  tax_phrase: FieldSchema,
  batch_no: FieldSchema,
  manufacturing_date: FieldSchema,
  expiry: FieldSchema,
  manufacturer_name_address: FieldSchema,
  manufacturing_licence: FieldSchema,
  marketed_by: FieldSchema,
  customer_care: FieldSchema,
  directions_for_use: FieldSchema,
  cautions: FieldSchema,
  section_headings: z.array(Occurrence),
  ingredients_block: z.object({
    status: Status,
    confidence: Confidence,
    box_2d: Box2d.nullable(),
    items_in_printed_order: z.array(z.string().min(1)),
  }).refine(f => f.status !== "PRESENT" || (f.box_2d !== null && f.items_in_printed_order.length > 0), "Ingredient evidence required"),
  claims: z.array(Occurrence),
  notes: z.string().describe("Anything odd, in one or two sentences. Empty string if nothing."),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
export type FieldResult = z.infer<typeof FieldSchema>;

/** JSON Schema for the model request. zod 4 can emit it directly. */
export const extractionJsonSchema = () => z.toJSONSchema(ExtractionSchema, { target: "draft-7", io: "input" });

/** Native [ymin,xmin,ymax,xmax] on 0..1000 to normalised x,y,width,height on 0..1. */
export function toNormalisedBox(b: [number, number, number, number]) {
  const [ymin, xmin, ymax, xmax] = b;
  const c = (n: number) => Math.min(1, Math.max(0, n / 1000));
  return { x: c(xmin), y: c(ymin), width: c(xmax) - c(xmin), height: c(ymax) - c(ymin) };
}

/** Pixel box for cropping and for glyph measurement. */
export function toPixelBox(b: [number, number, number, number], imgW: number, imgH: number) {
  const n = toNormalisedBox(b);
  return {
    left: Math.floor(n.x * imgW), top: Math.floor(n.y * imgH),
    width: Math.max(1, Math.ceil(n.width * imgW)), height: Math.max(1, Math.ceil(n.height * imgH)),
  };
}
