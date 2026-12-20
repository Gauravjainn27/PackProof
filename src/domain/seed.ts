import Papa from "papaparse";

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const arr = (items: string[]) => `array[${items.map(q).join(",")}]::text[]`;

/** Turns product_master.csv into INSERT statements. Run once, commit the CSV, never hardcode products in rules. */
export function buildProductSeedSql(csvText: string): string {
  const rows = Papa.parse<Record<string, string>>(csvText, { header: true, skipEmptyLines: true }).data;
  const values = rows.map((r) => {
    const mrpPaise = Math.round(Number(r.mrp_inr) * 100);
    if (!Number.isInteger(mrpPaise) || mrpPaise <= 0) throw new Error(`Bad MRP for ${r.product_code}: ${r.mrp_inr}`);
    const split = (s: string) => s.split(";").map((x) => x.trim()).filter(Boolean);
    return `(${q(r.product_code.trim())},${q(r.product_name.trim())},${q(r.variant.trim())},${q(r.net_quantity.trim())},${mrpPaise},${arr(split(r.ingredients_in_order))},${arr(split(r.approved_claims))})`;
  });
  return `insert into public.products (product_code, product_name, variant, net_quantity, mrp_paise, ingredients_in_order, approved_claims) values\n${values.join(",\n")}\non conflict (product_code) do nothing;\n`;
}
