/** Returns the first price found in the text as integer paise, or null. Never floats, never string comparison. */
export function parseMrpPaise(text: string): number | null {
  // Matches: MRP Rs 449 | MRP: Rs. 449.00 | MRP ₹449/- | Rs.1,299 | INR 449
  const m = text.match(/(?:rs\.?|inr|₹|\u20b9)\s*([0-9][0-9,]*)(?:\.(\d{1,2}))?/i)
    ?? text.match(/\bmrp\b[^0-9]{0,12}([0-9][0-9,]*)(?:\.(\d{1,2}))?/i);
  if (!m || m.index === undefined) return null;
  if (/^[.][0-9]|^[0-9]/.test(text.slice(m.index + m[0].length))) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)$/.test(m[1])) return null;
  const rupees = Number(m[1].replace(/,/g, ""));
  const paise = m[2] ? Number(m[2].padEnd(2, "0")) : 0;
  if (!Number.isSafeInteger(rupees * 100 + paise)) return null;
  return rupees * 100 + paise;
}

export function formatRupees(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem === 0 ? `Rs ${rupees}` : `Rs ${rupees}.${String(rem).padStart(2, "0")}`;
}

export type MrpVerdict =
  | { status: "PASS" }
  | { status: "FAIL"; expected: string; actual: string }
  | { status: "UNREADABLE" };

export function compareMrp(observed: string, expectedPaise: number): MrpVerdict {
  const got = parseMrpPaise(observed);
  if (got === null) return { status: "UNREADABLE" };
  return got === expectedPaise
    ? { status: "PASS" }
    : { status: "FAIL", expected: formatRupees(expectedPaise), actual: formatRupees(got) };
}

/** Rule 1.4: the exact words, and they must sit next to the MRP. Boxes are normalised 0..1. */
export type Box = { x: number; y: number; width: number; height: number };

export function isNextTo(a: Box, b: Box, maxGap = 0.08): boolean {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
  return Math.hypot(dx, dy) <= maxGap;
}

export function hasTaxPhrase(text: string): boolean {
  return /\binclusive\s+of\s+all\s+taxes\b/i.test(text);
}
