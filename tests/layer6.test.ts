import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { roles, type Profile } from "../src/lib/access";
import {
  timeline,
  elapsed,
  progress,
  reviewInput,
  auditSchema,
  type Flow,
} from "../src/lib/review";

const db = new PGlite();
const users = roles.map(() => randomUUID());
const product = randomUUID();
async function value(sql: string, args: unknown[] = []) {
  return (await db.query<{ x: string }>(sql, args)).rows[0].x;
}
beforeAll(async () => {
  await db.exec(
    "create schema auth;create table auth.users(id uuid primary key); create role anon;create role authenticated;create role service_role bypassrls;",
  );
  for (const file of [
    "001_packproof",
    "003_lock_browser_access",
    "004_version_extraction",
    "005_inspections",
    "006_review_workflow",
    "006_review_workflow",
  ])
    await db.exec(readFileSync("migrations/" + file + ".sql", "utf8"));
  for (const [i, role] of roles.entries()) {
    await db.query("insert into auth.users values ($1)", [users[i]]);
    await db.query(
      "insert into profiles(id,display_name,role) values($1,$2,$2)",
      [users[i], role],
    );
  }
  await db.query(
    "insert into products values ($1,'P2','Oil','Oil','200 ml',44900,'{}','{}')",
    [product],
  );
  await db.exec("set role service_role");
}, 90000);
afterAll(() => db.close());
async function fixture(art = randomUUID(), flag = false) {
  await db.query(
    "insert into artworks(id,title,artwork_code,product_id) values ($1,'Oil',$2,$3) on conflict do nothing",
    [art, art, product],
  );
  const v = await value(
    "select id x from create_version($1,$2,'path','x.png',$3,100,300,300)",
    [art, users[0], createHash("sha256").update(randomUUID()).digest("hex")],
  );
  const run = await value(
    "select claim_extraction($1,$2,'m','pr','s','im')->>'run_id' x",
    [v, users[0]],
  );
  await db.query("select finish_extraction($1,$2,$3,'{}','{}',null,null)", [
    v,
    users[0],
    run,
  ]);
  const report = await value(
    "select save_inspection($1,$2,$3,$4,'test',$5) x",
    [
      v,
      run,
      users[0],
      product,
      JSON.stringify({
        product: "P2",
        checks: Array(17).fill({}),
        findings: [],
        overall: flag ? "ISSUES_FOUND" : "NO_AUTOMATED_ISSUES",
        confirmed: [],
      }),
    ],
  );
  function act(
    step: number,
    action = step ? "APPROVED" : "SUBMIT",
    note: string | null = null,
    who = step,
    expected = report,
  ) {
    return value("select apply_review($1,$2,$3,$4,$5,$6)->>'status' x", [
      v,
      users[who],
      expected,
      step,
      action,
      note,
    ]);
  }
  return {
    art,
    v,
    report,
    act,
    status: () =>
      value("select status x from artwork_versions where id=$1", [v]),
  };
}
async function audit(a: string) {
  return auditSchema.parse(
    await value("select verify_review_history($1) x", [a]),
  );
}
it("resists unauthorized, stale and duplicate submissions", async () => {
  const x = await fixture();
  await expect(x.act(0, "SUBMIT", null, 1)).rejects.toThrow("FORBIDDEN_ROLE");
  await expect(x.act(0, "SUBMIT", null, 0, randomUUID())).rejects.toThrow(
    "STALE_REPORT",
  );
  expect(await x.act(0)).toBe("IN_REVIEW");
  await expect(x.act(0)).rejects.toThrow("STALE_STAGE");
  await expect(x.act(1, "APPROVED", null, 0)).rejects.toThrow(
    "SELF_APPROVAL_FORBIDDEN",
  );
  await expect(x.act(1, "APPROVED", null, 3)).rejects.toThrow(
    "WRONG_ROLE_FOR_STEP",
  );
  await expect(x.act(2)).rejects.toThrow("STALE_STAGE");
  await expect(x.act(1, "APPROVED", null, 1, randomUUID())).rejects.toThrow(
    "STALE_REPORT",
  );
  await x.act(1);
  await expect(x.act(1)).rejects.toThrow("STALE_STAGE");
});
for (let step = 1; step <= 5; step++)
  it(
    "rejects at step " + step + " and preserves the exact feedback",
    async () => {
      const x = await fixture();
      for (let i = 0; i < step; i++) await x.act(i);
      for (const note of [null, " \t\n", "\u200B"])
        await expect(x.act(step, "REJECTED", note)).rejects.toThrow(
          "COMMENT_REQUIRED",
        );
      await expect(x.act(step, "REJECTED", "x".repeat(1001))).rejects.toThrow(
        "COMMENT_TOO_LONG",
      );
      expect(await x.act(step, "REJECTED", "  Correct MRP  ")).toBe("REJECTED");
      await expect(x.act(step)).rejects.toThrow("VERSION_NOT_IN_REVIEW");
      const y = await fixture(x.art);
      expect(await x.status()).toBe("REJECTED");
      await y.act(0);
      await expect(y.act(2)).rejects.toThrow("STALE_STAGE");
      await y.act(1);
      const check = await audit(x.art);
      expect(check.ok).toBe(true);
      expect(
        check.entries.find((e) => e.event === "REVIEW_REJECTED")?.comment,
      ).toBe("Correct MRP");
    },
  );
it("keeps old print approval through failed and pending replacements, then swaps", async () => {
  const a = await fixture();
  for (let i = 0; i <= 5; i++) await a.act(i);
  const b = await fixture(a.art, true);
  for (let i = 0; i < 5; i++) await b.act(i);
  await expect(b.act(5)).rejects.toThrow("REPORT_NOT_CLEARED");
  await b.act(5, "REJECTED", "Fix the price");
  const c = await fixture(a.art);
  for (let i = 0; i < 5; i++) await c.act(i);
  expect(await a.status()).toBe("READY_TO_PRINT");
  expect(await c.act(5)).toBe("READY_TO_PRINT");
  expect(await a.status()).toBe("SUPERSEDED");
  await db.exec("set time zone 'Asia/Kolkata'");
  const log = await audit(a.art);
  expect(log.ok).toBe(true);
  expect(log.entries.some((e) => e.event === "VERSION_SUPERSEDED")).toBe(true);
});
it("withdraws unfinished review when a revision arrives", async () => {
  const x = await fixture();
  await x.act(0);
  await x.act(1);
  await fixture(x.art);
  expect(await x.status()).toBe("WITHDRAWN");
  await expect(x.act(2)).rejects.toThrow("VERSION_NOT_IN_REVIEW");
  const a = await audit(x.art);
  expect(a.ok).toBe(true);
  expect(a.entries.some((e) => e.event === "VERSION_WITHDRAWN")).toBe(true);
});
it("reconciles decisions and refuses release on a mismatch in a disposable DB", async () => {
  const x = await fixture();
  for (let i = 0; i < 5; i++) await x.act(i);
  // Simulate an extra decision in the log only. Never perform this on a hosted project.
  await db.query("select append_audit_event($1,'REVIEW_APPROVED',$2,'{}')", [
    x.art,
    users[1],
  ]);
  const log = await audit(x.art);
  expect(log.ok).toBe(false);
  expect(log.reason).toContain("decisions differ");
  await expect(x.act(5)).rejects.toThrow("AUDIT_FAILED");
  expect(await x.status()).toBe("IN_REVIEW");
});
it("limits workflow functions to the backend", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    expect(
      await value(
        "select bool_or(has_function_privilege($1,oid,'execute'))::text x from pg_proc where proname in ('verify_review_history','apply_review')",
        [role],
      ),
    ).toBe(role === "service_role" ? "true" : "false");
  }
});
it("rejects spoofed actor and role keys, invisible reasons and invalid step numbers", () => {
  const good = {
    report: product,
    step: 2,
    action: "REJECTED",
    comment: "Change the artwork",
  };
  expect(reviewInput.safeParse(good).success).toBe(true);
  for (const extra of [
    { role: "QUALITY" },
    { actor: users[2] },
    { comment: " \u200b" },
    { step: 6 },
    { comment: "x".repeat(1001) },
  ])
    expect(reviewInput.safeParse({ ...good, ...extra }).success).toBe(false);
});
it("times a pending stage from the preceding decision, with no timer after rejection", () => {
  const actor: Profile = {
    id: users[2],
    display_name: "brand",
    role: "BRAND_MANAGER",
  };
  const at = "2026-12-20T10:01:05Z";
  const v: Flow = {
    status: "IN_REVIEW",
    uploaded_by: users[0],
    uploaded_at: at,
    uploader: null,
    review_started_at: "2026-12-20T10:00:00Z",
    review_report_id: product,
    approval_events: [
      {
        step: 1,
        action: "APPROVED",
        actor_role: "DESIGN_LEAD",
        created_at: at,
        reviewer: null,
        comment: null,
      },
    ],
  };
  const t = timeline(v);
  expect(elapsed(t[0].started, t[0].closed)).toBe("1m 5s");
  expect(t[1].started).toBe(at);
  expect(t[2].started).toBe(null);
  expect(progress(v, actor).canDecide).toBe(true);
  expect(progress({ ...v, uploaded_by: actor.id }, actor).canDecide).toBe(
    false,
  );
  v.approval_events[0].action = "REJECTED";
  v.status = "REJECTED";
  expect(timeline(v)[1].started).toBe(null);
  expect(progress(v, actor).canDecide).toBe(false);
});
