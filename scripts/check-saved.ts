// Read-only regression check. Run locally with Node's --env-file=.env.local flag.
// The production application never imports the pack reader.
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { samples } from "./pack-input";
import { inspect } from "../src/domain/compliance/inspect";
import {
  missingFields,
  rowsFor,
  type Report,
} from "../src/domain/compliance/report";
import { toCheckResultsCsv } from "../src/domain/compliance/csv";
import { checkSubmission } from "../src/domain/compliance/submission";
import {
  ExtractionSchema,
  SCHEMA_VERSION,
} from "../src/services/vision/schema";
import { PROMPT_VERSION } from "../src/services/vision/prompt";
import { PREPROCESS_VERSION } from "../src/services/vision/gemini";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.SUPABASE_SECRET_KEY,
  model = process.env.GEMINI_MODELS?.split(",")[0].trim();
if (!url || !key || !model)
  throw Error(
    "Check .env.local for the project URL, secret key and first model.",
  );
const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pack = samples();
const { data: versions, error } = await db
  .from("artwork_versions")
  .select(
    "id,file_sha256,extraction_run_id,run:extraction_runs!extraction_run_id(id,model_id,prompt_version,schema_version,preprocess_version,status,source,extraction)",
  )
  .in(
    "file_sha256",
    pack.map((x) => x.sha),
  )
  .order("uploaded_at", { ascending: false });
if (error)
  throw Error(
    "Could not read version data. Verify the project, key and migration 004.",
  );
const { data: reports, error: read } = versions.length
  ? await db
      .from("inspection_reports")
      .select("version_id,extraction_run_id,report,created_at,rules_version")
      .in(
        "version_id",
        versions.map((v) => v.id),
      )
      .order("created_at", { ascending: false })
  : { data: [], error: null };
if (read || !reports) throw Error("Could not read saved reports.");
const results = [];
const rows = [];
const tags = (r: Report) =>
  r.findings.map((f) => [f.kind, f.status, ...f.rules].join("/")).sort();
for (const { artwork, sha, image, e, p } of pack) {
  const version = versions.find((v) => v.file_sha256 === sha);
  const run = Array.isArray(version?.run) ? version.run[0] : version?.run;
  const saved = reports.find(
    (r) =>
      r.version_id === version?.id &&
      r.extraction_run_id === version?.extraction_run_id,
  );
  const parsed = ExtractionSchema.safeParse(run?.extraction);
  const baseline = await inspect(e, p, image, missingFields(e));
  const expected = tags(baseline);
  if (
    !version ||
    !run ||
    run.status !== "COMPLETED" ||
    run.source !== "MODEL" ||
    !parsed.success ||
    !saved
  ) {
    results.push({
      artwork,
      status: !version
        ? "NO_UPLOAD"
        : !saved
          ? "NO_REPORT"
          : "CHECK_EXTRACTION",
      expected,
    });
    continue;
  }
  if (
    run.model_id !== model ||
    run.schema_version !== SCHEMA_VERSION ||
    run.prompt_version !== PROMPT_VERSION ||
    run.preprocess_version !== PREPROCESS_VERSION ||
    saved.rules_version !==
      (process.env.RULES_VERSION || "pilgrim-rules-v1") + "/inspector-2"
  ) {
    results.push({ artwork, status: "OLD_SETTINGS", expected });
    continue;
  }
  const r = await inspect(parsed.data, p, image, saved.report.confirmed, saved.report.verifiedPrefixes);
  const actual = tags(r);
  const status = !isDeepStrictEqual(r, saved.report)
    ? "REPORT_DIFFERS"
    : !isDeepStrictEqual(actual, expected)
      ? "FINDINGS_DIFFER"
      : "MATCH";
  results.push({
    artwork,
    status,
    expected,
    actual,
    version: version.id,
    model: run.model_id,
    report: r,
  });
  if (artwork !== "A02_v2") rows.push(...rowsFor(artwork, r));
}
mkdirSync(".local", { recursive: true });
writeFileSync(".local/layer5-saved.json", JSON.stringify(results, null, 2));
for (const r of results) console.log(r.artwork, r.status);
const matches = results.filter((x) => x.status === "MATCH").length;
console.log(
  matches +
    "/13 match the visual regression labels. Inspect the wording and locations separately.",
);
if (matches === 13) {
  const csv = toCheckResultsCsv(rows);
  const errors = checkSubmission(csv);
  if (errors.length) throw Error(errors.join("\n"));
  writeFileSync(".local/check_results.saved.csv", csv);
  console.log(
    "Saved candidate to .local/check_results.saved.csv. Review before copying.",
  );
} else {
  console.log(
    "No new CSV. Inspect .local/layer5-saved.json and the newest upload of each original.",
  );
  process.exitCode = 1;
}
