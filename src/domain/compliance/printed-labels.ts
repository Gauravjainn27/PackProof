import type { Extraction } from "../../services/vision/schema";
import { normalizeText } from "./normalize";

// The supplied pack family has a standalone PILGRIM wordmark. Never remove
// other text or hide a conflicting product name on a different panel.
export function productLines(e: Extraction) {
  const items = e.product_name.occurrences;
  const mark = (s: string) => normalizeText(s).replaceAll(" ", "") === "pilgrim";
  return items.filter(o => !mark(o.text) || !items.some(other =>
    other.panel === o.panel && !mark(other.text) && normalizeText(other.text).includes(" ")));
}

// A reader can capture only the value. A person may confirm the adjacent
// printed prefix, never edit the model response or waive a value mismatch.
export const prefixLabels = {
  mrp: "MRP",
  batch_no: "Batch No.",
  expiry: "Use before or Expiry",
} as const;
export type Prefix = keyof typeof prefixLabels;
export function prefixChecks(e: Extraction): Prefix[] {
  return (Object.keys(prefixLabels) as Prefix[]).filter(k => {
    const f = e[k];
    if (f.status !== "PRESENT" || f.confidence === "LOW" || f.occurrences.length !== 1)
      return false;
    const value = f.occurrences[0].text.trim();
    switch (k) {
      case "mrp": return /^rs\.?\s*[0-9][0-9,]*(?:\.\d{1,2})?$/i.test(value);
      case "batch_no": return /^(?=.*\d)[a-z0-9][a-z0-9/-]*$/i.test(value);
      case "expiry": return /^(?:0?[1-9]|1[0-2])[./-][12]\d{3}$/.test(value);
    }
  });
}
export function validPrefixes(e: Extraction, selected: readonly string[]) {
  const allowed: string[] = prefixChecks(e);
  return selected.length === new Set(selected).size && selected.every(k => allowed.includes(k));
}
