import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import {
  digest,
  inspectFile,
  readUpload,
  limit,
} from "../src/lib/artwork-file";
import { trustedOrigin } from "../src/lib/access";
const image = () =>
  sharp({ create: { width: 18, height: 23, channels: 3, background: "red" } });
describe("Private artwork validation", () => {
  for (const format of ["png", "jpeg", "webp"] as const)
    it("fully decodes " + format, async () => {
      const b = await image()[format]().toBuffer();
      expect(
        await inspectFile(b, "file." + format, "image/" + format),
      ).toMatchObject({ width: 18, height: 23, hash: digest(b) });
    });
  it("rejects fake PNG, truncated data, incorrect declarations and paths", async () => {
    const png = await image().png().toBuffer();
    for (const b of [
      Buffer.from("<svg/>"),
      png.subarray(0, 34),
      Buffer.alloc(0),
    ])
      await expect(inspectFile(b, "x.png", "image/png")).rejects.toThrow();
    for (const f of ["x.jpg", "..%2Fx.png", "bad%00.png", "%", "..%5Cx.png"])
      await expect(inspectFile(png, f, "image/png")).rejects.toThrow();
    await expect(inspectFile(png, "x.png", "image/jpeg")).rejects.toThrow();
  });
  it("counts actual bytes without a content-length header", async () => {
    const req = new Request("http://localhost", {
      method: "POST",
      body: new Uint8Array(limit + 1),
    });
    await expect(readUpload(req)).rejects.toMatchObject({ status: 413 });
  });
  it("checks the origin including the port", () => {
    expect(trustedOrigin("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(trustedOrigin("http://localhost:3001", "localhost:3000")).toBe(
      false,
    );
    expect(trustedOrigin(null, "localhost:3000")).toBe(false);
  });
});
describe("Version extraction leases", () => {
  const designer = randomUUID(),
    other = randomUUID();
  let db: PGlite;
  async function one(sql: string, args: unknown[] = []) {
    return (await db.query<{ value: string }>(sql, args)).rows[0].value;
  }
  async function version(hash: string, art = randomUUID()) {
    await db.query(
      "insert into artworks(id,title,artwork_code) values($1,'test',$2) on conflict do nothing",
      [art, art],
    );
    return one(
      "select id as value from create_version($1,$2,'path','image.png',$3,20,2,2)",
      [art, designer, hash],
    );
  }
  const claim = async (v: string, actor = designer, prompt = "a") =>
    (
      await db.query<{ value: { kind: string; run_id: string } }>(
        "select claim_extraction($1,$2,'model',$3,'schema','prep') as value",
        [v, actor, prompt],
      )
    ).rows[0].value;
  const finish = (v: string, r: string, err: string | null = null) =>
    one("select finish_extraction($1,$2,$3,'{}','{}',null,$4)::text as value", [
      v,
      designer,
      r,
      err,
    ]);
  const hash = () => digest(Buffer.from(randomUUID()));
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(
      "create schema auth;create table auth.users(id uuid primary key);create role service_role bypassrls;create role anon;create role authenticated;",
    );
    for (const file of [
      "001_packproof",
      "003_lock_browser_access",
      "004_version_extraction",
      "004_version_extraction",
      "005_inspections",
      "005_inspections",
    ])
      await db.exec(readFileSync("migrations/" + file + ".sql", "utf8"));
    for (const [i, role] of [
      [designer, "DESIGNER"],
      [other, "QUALITY"],
    ]) {
      await db.query("insert into auth.users values ($1)", [i]);
      await db.query(
        "insert into profiles(id,display_name,role) values($1,$2,$3)",
        [i, "test", role],
      );
    }
    await db.exec("set role service_role");
  }, 60000);
  afterAll(async () => {
    await db.close();
  });
  it("blocks browser RPC access", async () => {
    for (const who of ["anon", "authenticated"])
      expect(
        await one(
          "select bool_or(has_function_privilege($1,oid,'execute'))::text as value from pg_proc where proname in ('claim_extraction','finish_extraction')",
          [who],
        ),
      ).toBe("false");
  });
  it("limits extraction to designer", async () => {
    await expect(claim(await version(hash()), other)).rejects.toThrow(
      /FORBIDDEN_ROLE/,
    );
  });
  it("separates duplicate detection, busy, completed, existing and a new prompt", async () => {
    const h = hash(),
      a = randomUUID(),
      v = await version(h, a),
      w = await version(h);
    await expect(version(h, a)).rejects.toThrow(/DUPLICATE_UPLOAD/);
    const x = await claim(v);
    expect(x.kind).toBe("FRESH");
    expect((await claim(w)).kind).toBe("BUSY");
    expect((await claim(v)).kind).toBe("BUSY");
    expect(await finish(v, x.run_id)).toBe("true");
    expect(await finish(v, x.run_id)).toBe("false");
    expect((await claim(v)).kind).toBe("EXISTING");
    expect(await claim(w)).toEqual({ kind: "CACHE", run_id: x.run_id });
    expect((await claim(w, designer, "b")).kind).toBe("FRESH");
  });
  it("isolates failed attempts and test fixtures", async () => {
    const h = hash(),
      v = await version(h);
    await db.query(
      "insert into extraction_runs(file_sha256,provider,model_id,prompt_version,schema_version,preprocess_version,source,status,extraction) values($1,'google','model','a','schema','prep','TEST_FIXTURE','COMPLETED','{}')",
      [h],
    );
    const x = await claim(v);
    expect(x.kind).toBe("FRESH");
    await finish(v, x.run_id, "RATE_LIMITED");
    expect((await claim(v)).kind).toBe("FRESH");
  });
  it("reclaims a stale job and rejects late completion", async () => {
    const v = await version(hash()),
      x = await claim(v);
    await db.query(
      "update extraction_runs set started_at=now()-interval '4 min' where id=$1",
      [x.run_id],
    );
    const y = await claim(v);
    expect(y.kind).toBe("FRESH");
    expect(y.run_id).not.toBe(x.run_id);
    expect(await finish(v, x.run_id)).toBe("false");
  });
  it("saves reports atomically, refuses stale writes and does not grant approval", async () => {
    const art = randomUUID(),
      v = await version(hash(), art),
      x = await claim(v);
    const pid = await one(
      "insert into products(product_code,product_name,variant,net_quantity,mrp_paise,ingredients_in_order,approved_claims) values('T','Test','X','5 g',500,'{}','{}') returning id as value",
    );
    await db.query("update artworks set product_id=$1 where id=$2", [pid, art]);
    const rep = {
      product: "T",
      overall: "ISSUES_FOUND",
      checks: Array(17).fill({}),
      confirmed: [],
      findings: [
        {
          kind: "MRP_MISMATCH",
          status: "FAIL",
          rules: ["1.3"],
          detail: "Price",
          evidence: [],
        },
      ],
    };
    const save = (
      who = designer,
      run = x.run_id,
      report = rep,
      prev: string | null = null,
    ) =>
      one("select save_inspection($1,$2,$3,$4,'test',$5,$6) as value", [
        v,
        run,
        who,
        pid,
        JSON.stringify(report),
        prev,
      ]);
    for (const who of ["anon", "authenticated"])
      expect(
        await one(
          "select has_function_privilege($1,oid,'execute')::text as value from pg_proc where proname='save_inspection'",
          [who],
        ),
      ).toBe("false");
    await expect(save()).rejects.toThrow(/STALE_EXTRACTION/);
    await finish(v, x.run_id);
    await expect(save(other)).rejects.toThrow(/FORBIDDEN_ROLE/);
    await expect(save(designer, randomUUID())).rejects.toThrow(
      /STALE_EXTRACTION/,
    );
    await expect(
      save(designer, x.run_id, { ...rep, checks: [] }),
    ).rejects.toThrow(/INVALID_REPORT/);
    const id = await save();
    expect(await save()).toBe(id);
    expect(
      await one("select status as value from artwork_versions where id=$1", [
        v,
      ]),
    ).toBe("INSPECTED");
    expect(
      await one(
        "select count(*)::text as value from inspection_findings where report_id=$1",
        [id],
      ),
    ).toBe("1");
    expect(
      await one(
        "select count(*)::text as value from audit_events where artwork_id=$1 and event_type='INSPECTION_SAVED'",
        [art],
      ),
    ).toBe("1");
    const revised = { ...rep, overall: "NO_AUTOMATED_ISSUES", findings: [] };
    await expect(save(designer, x.run_id, revised)).rejects.toThrow(
      /REPORT_CHANGED/,
    );
    const next = await save(designer, x.run_id, revised, id);
    expect(next).not.toBe(id);
    expect(
      await one(
        "select review_report_id as value from submit_for_review($1,$2)",
        [v, designer],
      ),
    ).toBe(next);
    await expect(save()).rejects.toThrow(/VERSION_CLOSED/);
  });
  it("preserves withdrawal when the older request finishes", async () => {
    const art = randomUUID(),
      v = await version(hash(), art),
      x = await claim(v);
    await version(hash(), art);
    await finish(v, x.run_id);
    expect(
      await one("select status as value from artwork_versions where id=$1", [
        v,
      ]),
    ).toBe("WITHDRAWN");
    await expect(claim(v)).rejects.toThrow(/VERSION_CLOSED/);
  });
});

it("decodes all 13 supplied originals and distinguishes A02 from its revision", async () => {
  const { readdirSync } = await import("node:fs");
  const folder = "tests/fixtures/artworks/";
  const inputs = readdirSync(folder).filter((name) => name.endsWith(".png"));
  const hashes = new Set<string>();
  for (const name of inputs) {
    const meta = await inspectFile(
      readFileSync(folder + name),
      encodeURIComponent(name),
      "image/png",
    );
    hashes.add(meta.hash);
  }
  expect(inputs).toHaveLength(13);
  expect(hashes.size).toBe(13);
});
