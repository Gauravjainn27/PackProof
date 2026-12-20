import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";

let db: PGlite;
const users: Record<string, string> = {};
let n = 0;

const sha = () => createHash("sha256").update(String(++n) + randomUUID()).digest("hex");

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const r = await db.query<T>(sql, params);
  return r.rows;
}

async function newArtwork(code: string) {
  const [a] = await q<{ id: string }>(
    "insert into artworks (artwork_code, title) values ($1, $1) returning id", [code]);
  return a.id;
}

async function upload(artwork: string, actor: string) {
  const [v] = await q<any>(
    "select * from create_version($1,$2,$3,$4,$5,$6,$7,$8)",
    [artwork, actor, "p/" + randomUUID() + ".png", "x.png", sha(), 1000, 1204, 956]);
  return v;
}

async function saveReport(version: string, overall: string) {
  return (await q("insert into inspection_reports(version_id,rules_version,overall_status,master_match_status,report) values ($1,'test',$2,'MATCHED','{}') returning id", [version, overall]))[0].id;
}
async function toReview(version: string, actor: string, overall = "NO_AUTOMATED_ISSUES") {
  await saveReport(version, overall);
  await q("select set_inspection_status($1,'INSPECTING')", [version]);
  await q("select set_inspection_status($1,'INSPECTED')", [version]);
  await q("select * from submit_for_review($1,$2)", [version, actor]);
}

const act = (version: string, who: string, action: string, comment: string | null = null) =>
  q("select * from record_review_action($1,$2,$3,$4)", [version, users[who], action, comment]);

async function status(version: string) {
  return (await q<{ status: string }>("select status from artwork_versions where id=$1", [version]))[0].status;
}

async function fullApproval(version: string) {
  for (const who of ["lead", "brand", "reg", "qa", "vendor"]) await act(version, who, "APPROVED");
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create schema auth; create table auth.users (id uuid primary key); create role service_role;");
  await db.exec(readFileSync(new URL("../migrations/001_packproof.sql", import.meta.url), "utf8"));
  const roles: Record<string, string> = {
    designer: "DESIGNER", lead: "DESIGN_LEAD", brand: "BRAND_MANAGER",
    reg: "REGULATORY", qa: "QUALITY", vendor: "PRINT_VENDOR",
  };
  for (const [key, role] of Object.entries(roles)) {
    const id = randomUUID();
    users[key] = id;
    await q("insert into auth.users (id) values ($1)", [id]);
    await q("insert into profiles (id, display_name, role) values ($1,$2,$3)", [id, key, role]);
  }
});

describe("approval workflow", () => {
  it("runs the five stages in order and ends READY_TO_PRINT", async () => {
    const art = await newArtwork("T-happy");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await fullApproval(v.id);
    expect(await status(v.id)).toBe("READY_TO_PRINT");
    const ev = await q("select step, action from approval_events where version_id=$1 order by step", [v.id]);
    expect(ev.map((e: any) => e.step)).toEqual([1, 2, 3, 4, 5]);
  });

  it("blocks self approval by the uploader", async () => {
    const art = await newArtwork("T-self");
    const v = await upload(art, users.lead); // a design lead may upload
    await toReview(v.id, users.lead);
    await expect(act(v.id, "lead", "APPROVED")).rejects.toThrow(/SELF_APPROVAL_FORBIDDEN/);
  });

  it("blocks the designer from approving at all", async () => {
    const art = await newArtwork("T-designer");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await expect(act(v.id, "designer", "APPROVED")).rejects.toThrow(/SELF_APPROVAL_FORBIDDEN/);
  });

  it("blocks skipping a stage", async () => {
    const art = await newArtwork("T-skip");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await expect(act(v.id, "qa", "APPROVED")).rejects.toThrow(/WRONG_ROLE_FOR_STEP/);
    await expect(act(v.id, "vendor", "APPROVED")).rejects.toThrow(/WRONG_ROLE_FOR_STEP/);
  });

  it("blocks a repeated approval", async () => {
    const art = await newArtwork("T-repeat");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await act(v.id, "lead", "APPROVED");
    await expect(act(v.id, "lead", "APPROVED")).rejects.toThrow(/WRONG_ROLE_FOR_STEP/);
  });

  it("requires a comment to reject, then ends the review", async () => {
    const art = await newArtwork("T-reject");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await act(v.id, "lead", "APPROVED");
    await act(v.id, "brand", "APPROVED");
    await expect(act(v.id, "reg", "REJECTED", "   ")).rejects.toThrow(/COMMENT_REQUIRED/);
    await act(v.id, "reg", "REJECTED", "Declaration placement is wrong");
    expect(await status(v.id)).toBe("REJECTED");
    await expect(act(v.id, "qa", "APPROVED")).rejects.toThrow(/VERSION_NOT_IN_REVIEW/);
  });

  it("only lets designers or design leads upload", async () => {
    const art = await newArtwork("T-upload-role");
    await expect(upload(art, users.qa)).rejects.toThrow(/FORBIDDEN_ROLE/);
  });

  it("rejects the same file uploaded twice", async () => {
    const art = await newArtwork("T-dup");
    const fixed = sha();
    await q("select * from create_version($1,$2,'a.png','a.png',$3,10,10,10)", [art, users.designer, fixed]);
    await expect(
      q("select * from create_version($1,$2,'b.png','b.png',$3,10,10,10)", [art, users.designer, fixed]),
    ).rejects.toThrow(/DUPLICATE_UPLOAD/);
  });

  it("two reviewers acting at the same moment: only one wins", async () => {
    const art = await newArtwork("T-race");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    const results = await Promise.allSettled([
      act(v.id, "lead", "APPROVED"),
      act(v.id, "lead", "APPROVED"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const ev = await q("select * from approval_events where version_id=$1", [v.id]);
    expect(ev).toHaveLength(1);
  });
});

describe("versions", () => {
  it("withdraws an unfinished v1 when v2 is uploaded and keeps its history", async () => {
    const art = await newArtwork("T-withdraw");
    const v1 = await upload(art, users.designer);
    await toReview(v1.id, users.designer);
    await act(v1.id, "lead", "APPROVED");
    const v2 = await upload(art, users.designer);
    expect(v2.version_number).toBe(2);
    expect(await status(v1.id)).toBe("WITHDRAWN");
    const ev = await q("select action from approval_events where version_id=$1 order by created_at", [v1.id]);
    expect(ev.map((e: any) => e.action)).toEqual(["APPROVED", "WITHDRAWN"]);
    // v2 restarts at step 1
    await toReview(v2.id, users.designer);
    await expect(act(v2.id, "brand", "APPROVED")).rejects.toThrow(/WRONG_ROLE_FOR_STEP/);
    await act(v2.id, "lead", "APPROVED");
  });

  it("keeps a READY v1 printable until v2 finishes, then supersedes it atomically", async () => {
    const art = await newArtwork("T-supersede");
    const v1 = await upload(art, users.designer);
    await toReview(v1.id, users.designer);
    await fullApproval(v1.id);
    expect(await status(v1.id)).toBe("READY_TO_PRINT");

    const v2 = await upload(art, users.designer);
    expect(await status(v1.id)).toBe("READY_TO_PRINT");
    await toReview(v2.id, users.designer);
    await act(v2.id, "lead", "APPROVED");
    await act(v2.id, "brand", "APPROVED");
    expect(await status(v1.id)).toBe("READY_TO_PRINT");
    await act(v2.id, "reg", "APPROVED");
    await act(v2.id, "qa", "APPROVED");
    await act(v2.id, "vendor", "APPROVED");
    expect(await status(v1.id)).toBe("SUPERSEDED");
    expect(await status(v2.id)).toBe("READY_TO_PRINT");
  });

  it("the database refuses a second READY_TO_PRINT version", async () => {
    const art = await newArtwork("T-one-ready");
    const v1 = await upload(art, users.designer);
    await toReview(v1.id, users.designer);
    await fullApproval(v1.id);
    const v2 = await upload(art, users.designer);
    await expect(
      q("update artwork_versions set status='READY_TO_PRINT' where id=$1", [v2.id]),
    ).rejects.toThrow(/one_ready_version_per_artwork|duplicate key/);
  });
});

describe("append-only history and audit chain", () => {
  it("refuses update, delete and truncate on approval_events and audit_events", async () => {
    const art = await newArtwork("T-append");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await act(v.id, "lead", "APPROVED");
    for (const t of ["approval_events", "audit_events"]) {
      await expect(q(`update ${t} set id = id`)).rejects.toThrow(/APPEND_ONLY/);
      await expect(q(`delete from ${t}`)).rejects.toThrow(/APPEND_ONLY/);
      await expect(q(`truncate ${t}`)).rejects.toThrow(/APPEND_ONLY/);
    }
  });

  it("the API role has no update or delete privilege on them either", async () => {
    await db.exec("set role service_role");
    try {
      await expect(q("update approval_events set comment='x'")).rejects.toThrow(/permission denied/);
      await expect(q("delete from audit_events")).rejects.toThrow(/permission denied/);
      await expect(q("select count(*) from approval_events")).resolves.toBeTruthy();
    } finally {
      await db.exec("reset role");
    }
  });

  it("verifies an untouched chain", async () => {
    const art = await newArtwork("T-chain");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await fullApproval(v.id);
    const [r] = await q<any>("select * from verify_audit_chain($1)", [art]);
    expect(r.ok).toBe(true);
    expect(r.events_checked).toBe(7); // upload, submit, 5 approvals
  });

  it("detects tampering even by a privileged user who bypasses the trigger", async () => {
    const art = await newArtwork("T-tamper");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await act(v.id, "lead", "APPROVED");

    await db.exec("alter table audit_events disable trigger audit_events_no_change");
    await q("update audit_events set payload = jsonb_set(payload,'{role}','\"QUALITY\"') where artwork_id=$1 and seq=3", [art]);
    await db.exec("alter table audit_events enable trigger audit_events_no_change");

    const [r] = await q<any>("select * from verify_audit_chain($1)", [art]);
    expect(r.ok).toBe(false);
    expect(r.broken_at_seq).toBe(3);
  });

  it("detects a removed tail event", async () => {
    const art = await newArtwork("T-tail");
    const v = await upload(art, users.designer);
    await toReview(v.id, users.designer);
    await db.exec("alter table audit_events disable trigger audit_events_no_change");
    await q("delete from audit_events where artwork_id=$1 and seq=2", [art]);
    await db.exec("alter table audit_events enable trigger audit_events_no_change");
    const [r] = await q<any>("select * from verify_audit_chain($1)", [art]);
    expect(r.ok).toBe(false);
  });
});

describe("extraction cache and recovery", () => {
  const key = () => ["g", "gemini-x", "extract-v1", "schema-v1", "orig-v1"];

  it("allows one completed run per cache key and source", async () => {
    const s = sha();
    const ins = (status: string, source = "MODEL") =>
      q(`insert into extraction_runs (file_sha256, provider, model_id, prompt_version, schema_version,
           preprocess_version, source, status) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [s, ...key(), source, status]);
    await ins("COMPLETED");
    await expect(ins("COMPLETED")).rejects.toThrow(/duplicate key/);
    await ins("COMPLETED", "HUMAN_CORRECTED"); // a different source is a separate row
  });

  it("allows only one in-flight attempt, and recovers stale ones", async () => {
    const s = sha();
    const ins = () =>
      q(`insert into extraction_runs (file_sha256, provider, model_id, prompt_version, schema_version,
           preprocess_version, status, started_at)
         values ($1,$2,$3,$4,$5,$6,'PROCESSING', now() - interval '10 minutes')`, [s, ...key()]);
    await ins();
    await expect(ins()).rejects.toThrow(/duplicate key/);
    const [r] = await q<any>("select recover_stale_extractions('3 minutes') as n");
    expect(r.n).toBeGreaterThanOrEqual(1);
    await ins(); // now a retry may start
  });
});

describe("report handoff", () => {
  it("requires a saved report even when status says inspected", async () => {
    const v = await upload(await newArtwork("T-no-report"), users.designer);
    await q("select set_inspection_status($1,'INSPECTED')", [v.id]);
    const submit = () => q("select * from submit_for_review($1,$2)", [v.id, users.designer]);
    await expect(submit()).rejects.toThrow(/REPORT_REQUIRED/);
    await saveReport(v.id,"EXTRACTION_FAILED");
    await expect(submit()).rejects.toThrow(/EXTRACTION_FAILED/);
  });
  it("links a review to its report and allows a reasoned rejection", async () => {
    const v = await upload(await newArtwork("T-bad-mrp"), users.designer);
    await toReview(v.id,users.designer,"ISSUES_FOUND");
    const [r] = await q("select ir.version_id from artwork_versions v join inspection_reports ir on ir.id=v.review_report_id where v.id=$1",[v.id]);
    expect(r.version_id).toBe(v.id);
    await expect(act(v.id,"lead","REJECTED","\n\t ")).rejects.toThrow(/COMMENT_REQUIRED/);
    await act(v.id,"lead","REJECTED","Please correct the price");
    expect(await status(v.id)).toBe("REJECTED");
  });
  it("a later clean report cannot silently clear the submitted one", async () => {
    const v = await upload(await newArtwork("T-no-switch"), users.designer);
    await toReview(v.id,users.designer,"ISSUES_FOUND");
    await saveReport(v.id,"NO_AUTOMATED_ISSUES");
    await expect(fullApproval(v.id)).rejects.toThrow(/REPORT_NOT_CLEARED/);
    expect(await status(v.id)).toBe("IN_REVIEW");
    await act(v.id,"vendor","REJECTED","Still unresolved");
  });
  it("no events is not a verified history", async () => {
    const [row] = await q("select * from verify_audit_chain($1)", [randomUUID()]);
    expect(row.ok).toBe(false);
  });
});
