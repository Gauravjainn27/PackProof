import type { Extraction } from "../../services/vision/schema";
import type { CheckRow } from "./csv";
export const declarations = {
  product_name: ["1.1", "Product name"],
  net_quantity: ["1.2", "Net quantity"],
  mrp: ["1.3", "MRP"],
  tax_phrase: ["1.4", "Inclusive of all taxes"],
  batch_no: ["1.5", "Batch number"],
  manufacturing_date: ["1.6", "Manufacturing date"],
  expiry: ["1.7", "Expiry"],
  manufacturer_name_address: ["1.8", "Manufacturer and address"],
  manufacturing_licence: ["1.9", "Manufacturing licence"],
  customer_care: ["1.10", "Customer care"],
  ingredients_block: ["1.11", "Ingredients"],
  directions_for_use: ["1.12", "Directions for use"],
  cautions: ["1.12", "Cautions"],
} as const;
export type Field = keyof typeof declarations;
export const keys = Object.keys(declarations) as Field[];
export const ruleNames: Record<string, string> = {
  ...Object.fromEntries(Object.values(declarations)),
  "1.12": "Directions and cautions",
  "2.1": "Relative print size",
  "2.2": "Spelling",
  "3.1": "Approved claims",
  "3.2": "Therapeutic language",
  "3.3": "Absolute promises",
};
export const missingFields = (e: Extraction) =>
  keys.filter((k) => e[k].status === "NOT_FOUND");
export type Evidence = Extraction["claims"][number] & { region?: string };
export type Finding = {
  rules: string[];
  kind: string;
  detail: string;
  status: "FAIL" | "NEEDS_REVIEW";
  evidence: Evidence[];
};
export type Report = {
  overall: "ISSUES_FOUND" | "NEEDS_REVIEW" | "NO_AUTOMATED_ISSUES";
  product: string;
  confirmed: Field[];
  verifiedPrefixes?: import("./printed-labels").Prefix[];
  findings: Finding[];
  checks: {
    code: string;
    label: string;
    status: "PASS" | "FAIL" | "NEEDS_REVIEW" | "SKIPPED";
  }[];
  measurements: {
    reference: number | null;
    targets: { field: string; heights: (number | null)[]; status: string }[];
  };
};
export function rowsFor(artwork: string, r: Report): CheckRow[] {
  return r.findings.length
    ? r.findings.map((f) => ({
        artwork,
        error_type: f.status === "FAIL" ? f.kind : "REVIEW_" + f.kind,
        detail:
          "Rule " +
          f.rules.join(" / ") +
          " | " +
          f.detail +
          " | " +
          ([...new Set(f.evidence.map((o) => o.region || o.panel))].join(
            " + ",
          ) || "Whole pack"),
      }))
    : [{ artwork, error_type: "NONE", detail: "No automated issues found" }];
}
