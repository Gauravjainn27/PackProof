import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { samples } from "./pack-input";
import { inspect } from "../src/domain/compliance/inspect";
import { missingFields, rowsFor } from "../src/domain/compliance/report";
import { toCheckResultsCsv } from "../src/domain/compliance/csv";
import { checkSubmission } from "../src/domain/compliance/submission";

const results = [];
for (const { artwork, sha, image, e, p } of samples()) {
  // These particular transcriptions were reviewed visually. Never auto-confirm Gemini misses.
  const report = await inspect(e, p, image, missingFields(e));
  console.log(
    artwork,
    p.product_code,
    report.measurements.reference,
    report.measurements.targets.map((t) => t.heights.join("/")).join(" "),
    report.findings.map((f) => f.kind).join(", ") || report.overall,
  );
  results.push({ artwork, sha, source: "VISUAL_TRANSCRIPTION", report });
}
mkdirSync(".local", { recursive: true });
writeFileSync(".local/layer5-results.json", JSON.stringify(results, null, 2));
if (
  results.some(
    (r) =>
      r.report.findings.some((f) => f.status === "NEEDS_REVIEW") ||
      r.report.overall === "NEEDS_REVIEW",
  )
)
  throw Error("Unresolved review. See .local/layer5-results.json");
const csv = toCheckResultsCsv(
  results
    .filter((r) => r.artwork !== "A02_v2")
    .flatMap((r) => rowsFor(r.artwork, r.report)),
);
const errors = checkSubmission(csv);
if (errors.length) throw Error(errors.join("\n"));
mkdirSync("output", { recursive: true });
const path = "output/check_results.csv";
const dest =
  existsSync(path) &&
  readFileSync(path, "utf8").replaceAll("\r\n", "\n") !== csv
    ? ".local/check_results.candidate.csv"
    : path;
writeFileSync(dest, csv);
console.log(
  "Manual transcription + original pixel regression, no Gemini calls. Wrote " +
    dest,
);
