import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

describe("002_storage.sql", () => {
  it("creates one private bucket, and a second run changes nothing", async () => {
    const db = new PGlite();
    await db.exec(`create schema storage; create table storage.buckets(
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
    const sql = readFileSync(new URL("../migrations/002_storage.sql", import.meta.url), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    const r = await db.query<any>("select * from storage.buckets");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].id).toBe("artwork-files");
    expect(r.rows[0].public).toBe(false);
    expect(Number(r.rows[0].file_size_limit)).toBe(10485760);
    expect(r.rows[0].allowed_mime_types).toEqual(["image/png", "image/jpeg", "image/webp"]);
  });

  it("re-asserts private if someone made the bucket public", async () => {
    const db = new PGlite();
    await db.exec(`create schema storage; create table storage.buckets(
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      insert into storage.buckets values ('artwork-files','artwork-files',true,1,'{}');`);
    await db.exec(readFileSync(new URL("../migrations/002_storage.sql", import.meta.url), "utf8"));
    const r = await db.query<any>("select public from storage.buckets");
    expect(r.rows[0].public).toBe(false);
  });
});
