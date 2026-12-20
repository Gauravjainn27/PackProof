// Check local release contents. This never sends a request to the project or the model.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
const read = (f) => readFileSync(f, "utf8").replace(/^\uFEFF/, "");
const check = (ok, what) => {
  console.log(ok ? "PASS" : "CHECK", what);
  if (!ok) process.exitCode = 1;
};
const csv = "output/check_results.csv";
const required = [
  "package.json",
  "package-lock.json",
  "README.md",
  "BUILD_LOG.md",
  csv,
  "next.config.mjs",
  "src/app/api/versions/[id]/review/route.ts",
  "src/app/api/versions/[id]/inspect/route.ts",
  "src/app/api/versions/[id]/extract/route.ts",
  "src/app/api/artworks/[id]/audit/route.ts",
  "tests/fixtures/product_master.csv",
  "tests/fixtures/rules.md",
  "migrations/006_review_workflow.sql",
];
check(
  Number(process.versions.node.split(".")[0]) === 24,
  "Node 24 matches the local reference build",
);
for (const path of required) check(existsSync(path), path);
if (required.some((f) => !existsSync(f))) process.exit(1);
const log = read("BUILD_LOG.md");
check(
  log.length > 1000 &&
    !/(Core remains unchanged|TODO|REPLACE_ME|<insert here>)/i.test(log),
  "Substantive build log without common placeholders",
);
check(
  !/web app still needs to be built/i.test(read("README.md")),
  "Reviewer README is current",
);
const c = spawnSync(
  process.execPath,
  ["--import", "tsx", "scripts/validate-csv.ts"],
  { stdio: "inherit" },
);
check(c.status === 0, "CSV syntax and artwork coverage");
const art = "tests/fixtures/artworks/";
const inputs = readdirSync(art).filter((f) => f.endsWith(".png"));
const ids = inputs.map((f) =>
  createHash("sha256")
    .update(readFileSync(art + f))
    .digest("hex"),
);
const obs = "tests/fixtures/observations/";
const records = readdirSync(obs)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(read(obs + f)));
check(
  new Set(ids).size === 13 &&
    inputs.length === 13 &&
    records.length === 13 &&
    ids.every((i) =>
      records.some(
        (x) => x.sha256 === i && x.source === "VISUAL_TRANSCRIPTION",
      ),
    ),
  "13 originals with separate visual transcripts",
);
if (process.argv.includes("--git")) {
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    const tracked = git("ls-files", "-z").split("\0").filter(Boolean);
    const blocked = tracked.filter((f) =>
      /(^|\/)(\.local|\.next|node_modules|\.vercel)(\/|$)|(^|\/)\.env($|\.(?!example$))|\.(pem|key|mp4|mkv|zip)$/i.test(
        f,
      ),
    );
    check(
      !blocked.length,
      "No sensitive or generated paths tracked" +
        (blocked.length ? " (" + blocked.join(", ") + ")" : ""),
    );
    const needed = [
      ...required,
      ...inputs.map((f) => art + f),
      ...readdirSync(obs).map((f) => obs + f),
      ...readdirSync("migrations")
        .filter((f) => f.endsWith(".sql"))
        .map((f) => "migrations/" + f),
    ];
    const missing = needed.filter((f) => !tracked.includes(f));
    check(
      !missing.length,
      "Required artifacts tracked" +
        (missing.length ? " (" + missing.join(", ") + ")" : ""),
    );
    check(
      !git("status", "--porcelain").trim(),
      "Clean working tree after commit",
    );
    check(
      !git(
        "log",
        "--format=",
        "--name-only",
        "--all",
        "--",
        ".env",
        ".env.local",
        ".env.production",
        ".local",
        ".vercel",
      ).trim(),
      "No common private paths found in local Git history",
    );
    console.log("Commit", git("rev-parse", "--short=12", "HEAD").trim());
  } catch {
    check(false, "Run --git in the committed PackProof repository root");
  }
}
console.log(
  "Path checks cannot detect every secret. Inspect the staged diff, Git history, production URL and recording manually.",
);
