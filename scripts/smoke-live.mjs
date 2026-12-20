// Public, signed-out checks only. Never sends tokens, cookies or form data.
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
let app;
try {
  app = new URL(process.argv[2]);
} catch {}
if (
  !app ||
  app.pathname !== "/" ||
  app.username ||
  app.password ||
  app.search ||
  app.hash ||
  !(
    app.protocol === "https:" ||
    (app.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(app.hostname))
  )
) {
  console.error(
    "Supply your PackProof HTTPS origin, without a path, credentials or query. Local HTTP is allowed on localhost.",
  );
  process.exit(2);
}
const checks = [];
for (const path of ["/", "/login", "/artworks", "/api/me", "/api/artworks"]) {
  const start = performance.now();
  let result = "Unexpected response",
    ok = false,
    status = 0;
  try {
    const r = await fetch(new URL(path, app), {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    status = r.status;
    if (path === "/login") {
      const html = await r.text();
      ok =
        status === 200 &&
        /PackProof/i.test(html) &&
        html.includes('type="password"') &&
        html.includes('type="email"');
      result = "PackProof sign-in page";
    } else if (path.startsWith("/api/")) {
      const type = r.headers.get("content-type") || "";
      const cache = r.headers.get("cache-control") || "";
      ok =
        status === 401 &&
        type.includes("application/json") &&
        cache.includes("no-store") &&
        cache.includes("private");
      result = "401 JSON, private and no-store";
    } else {
      const dest = new URL(r.headers.get("location") || "/", app);
      const next = path === "/" ? "/artworks" : "/login";
      ok =
        [302, 303, 307, 308].includes(status) &&
        dest.origin === app.origin &&
        dest.pathname === next &&
        !dest.search;
      result = "Same-origin redirect to " + next;
    }
  } catch {
    result = "Request failed or exceeded 20 seconds";
  }
  const ms = Math.round(performance.now() - start);
  console.log(ok ? "PASS" : "CHECK", path, "HTTP", status, result, ms + "ms");
  checks.push({ path, ok, status, expected: result, ms });
}
const ok = checks.every((c) => c.ok);
mkdirSync(".local", { recursive: true });
const time = new Date().toISOString();
const output = ".local/smoke-" + time.replaceAll(":", "-") + ".json";
writeFileSync(
  output,
  JSON.stringify(
    { origin: app.origin, checkedAt: time, signedOutOnly: true, ok, checks },
    null,
    2,
  ),
);
console.log(
  "Saved " +
    output +
    ". Sign-in, database, private storage, AI and workflow require the manual acceptance run.",
);
if (!ok) process.exitCode = 1;
