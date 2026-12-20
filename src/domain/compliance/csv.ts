export type CheckRow = { artwork: string; error_type: string; detail: string };

/** Spreadsheet programs run cells that start with = + - @ as formulas. Prefix those with an apostrophe. */
export function safeCell(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Header is exactly: artwork,error_type,detail. Rows are sorted so the file is byte-for-byte reproducible. */
export function toCheckResultsCsv(rows: CheckRow[]): string {
  const sorted = [...rows].sort((a, b) =>
    a.artwork.localeCompare(b.artwork) ||
    a.error_type.localeCompare(b.error_type) ||
    a.detail.localeCompare(b.detail));
  const lines = ["artwork,error_type,detail", ...sorted.map((r) =>
    [r.artwork, r.error_type, r.detail].map(safeCell).join(","))];
  return lines.join("\n") + "\n";
}
