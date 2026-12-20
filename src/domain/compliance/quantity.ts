export type UnitFamily = "volume" | "mass";
export type Quantity = {
  amount: number;          // as printed
  unit: "ml" | "l" | "g" | "kg";
  family: UnitFamily;
  baseAmount: number;      // in ml or g
};

const UNIT_MAP: Record<string, Quantity["unit"]> = {
  ml: "ml", millilitre: "ml", milliliter: "ml", millilitres: "ml", milliliters: "ml",
  l: "l", ltr: "l", litre: "l", liter: "l", litres: "l", liters: "l",
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g", gr: "g",
  kg: "kg", kgs: "kg", kilogram: "kg", kilograms: "kg",
};

/** Parses "30 ml", "30ML", "Net Qty: 200 g", "NET WT. 50g", "0.2 L". Returns null if no quantity is found. */
export function parseQuantity(text: string): Quantity | null {
  const m = text.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(millilitres?|milliliters?|kilograms?|kgs?|litres?|liters?|ltr|ml|gms?|grams?|gr|g|l)\b/);
  if (!m) return null;
  const amount = Number(m[1].replace(",", "."));
  const unit = UNIT_MAP[m[2]];
  if (!unit || !Number.isFinite(amount)) return null;
  const family: UnitFamily = unit === "ml" || unit === "l" ? "volume" : "mass";
  const baseAmount = unit === "l" || unit === "kg" ? amount * 1000 : amount;
  return { amount, unit, family, baseAmount };
}

export type QuantityVerdict =
  | { status: "PASS"; note?: string }
  | { status: "FAIL"; reason: "UNIT_FAMILY" | "UNIT" | "VALUE"; expected: string; actual: string }
  | { status: "UNREADABLE" };

/** Rule 1.2: number plus unit must match the master. Compare amount and unit separately, even if conversion gives the same volume. */
export function compareNetQuantity(observed: string, expectedText: string): QuantityVerdict {
  const expected = parseQuantity(expectedText);
  if (!expected) throw new Error(`Master net quantity is not parseable: ${expectedText}`);
  const got = parseQuantity(observed);
  if (!got) return { status: "UNREADABLE" };
  const pair = { expected: `${expected.amount} ${expected.unit}`, actual: `${got.amount} ${got.unit}` };
  if (got.family !== expected.family) return { status: "FAIL", reason: "UNIT_FAMILY", ...pair };
  if (got.unit === expected.unit) {
    return got.amount === expected.amount ? { status: "PASS" } : { status: "FAIL", reason: "VALUE", ...pair };
  }
  return { status: "FAIL", reason: "UNIT", ...pair };
}
