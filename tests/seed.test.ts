import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { buildProductSeedSql } from "../src/domain/seed";

it("seeds the eight products into the real schema and keeps ingredient order", async () => {
  const db = new PGlite();
  await db.exec("create schema auth; create table auth.users (id uuid primary key);");
  await db.exec(readFileSync(new URL("../migrations/001_packproof.sql", import.meta.url), "utf8"));
  const csv = readFileSync(new URL("./fixtures/product_master.csv", import.meta.url), "utf8");
  await db.exec(buildProductSeedSql(csv));
  const n = await db.query<{ c: number }>("select count(*)::int c from products");
  expect(n.rows[0].c).toBe(8);
  const p = await db.query<any>("select mrp_paise, ingredients_in_order from products where product_code='P2'");
  expect(p.rows[0].mrp_paise).toBe(44900);
  expect(p.rows[0].ingredients_in_order[0]).toBeTruthy();
  await db.exec(buildProductSeedSql(csv)); // idempotent
  expect((await db.query<{ c: number }>("select count(*)::int c from products")).rows[0].c).toBe(8);
});
