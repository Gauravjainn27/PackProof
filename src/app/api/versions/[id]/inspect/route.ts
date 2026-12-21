import { z } from "zod";
import { validPrefixes } from "@/domain/compliance/printed-labels";
import { allowWrite, identify, fail, json } from "@/lib/auth";
import { backend } from "@/lib/session";
import { mayCreate } from "@/lib/access";
import { getOriginal } from "@/lib/private-files";
import { versionData } from "@/lib/version-data";
import { listArtworks, listProducts } from "@/lib/data";
import { inspect } from "@/domain/compliance/inspect";
import { missingFields } from "@/domain/compliance/report";

export const runtime = "nodejs";
const body = z.strictObject({
  artwork: z.uuid(),
  runId: z.uuid(),
  previous: z.uuid().nullable(),
  verifiedPrefixes: z.array(z.enum(["mrp", "batch_no", "expiry"])).max(3).default([]),
  confirmed: z.array(z.string().max(64)).max(13),
});
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!allowWrite(req)) return fail("Invalid origin or format.", 403);
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  if (!mayCreate(a.profile))
    return fail("Only designers can run inspections.", 403);
  const { id } = await params;
  const input = body.safeParse(await req.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !input.success)
    return fail("Invalid inspection request.", 400);
  const { artwork, runId, previous, confirmed } = input.data;
  try {
    const [[record], products, versions] = await Promise.all([
      listArtworks(a.profile, artwork),
      listProducts(a.profile),
      versionData(a.profile, artwork),
    ]);
    const version = versions.find((v) => v.id === id);
    if (!record || !version) return fail("Artwork version unavailable.", 404);
    const run = version.run;
    if (
      !["UPLOADED", "INSPECTED"].includes(version.status) ||
      run?.status !== "COMPLETED" ||
      run.id !== runId ||
      !run.extraction
    )
      return fail("Refresh the version and check its extraction.", 409);
    const p = products.find((p) => p.id === record.product_id);
    if (!p) return fail("Link a master product before running checks.", 409);
    const missing: string[] = missingFields(run.extraction);
    if (
      new Set(confirmed).size !== confirmed.length ||
      confirmed.some((k) => !missing.includes(k))
    )
      return fail("Check the missing declarations again.", 400);
    const verified = input.data.verifiedPrefixes;
    if (!validPrefixes(run.extraction, verified))
      return fail("Check the printed labels again.", 400);
    const file = await getOriginal(id);
    if (!file) return fail("Original unavailable.", 404);
    const report = await inspect(run.extraction, p, file.bytes, confirmed, verified);
    const { error, data } = await backend().rpc("save_inspection", {
      p_actor: a.profile.id,
      p_version: id,
      p_product: p.id,
      p_run: runId,
      p_rules:
        (process.env.RULES_VERSION || "pilgrim-rules-v1") + "/inspector-2",
      p_report: report,
      p_previous: previous,
    });
    if (error) {
      if (
        /STALE_EXTRACTION|VERSION_CLOSED|MASTER_CHANGED|REPORT_CHANGED/.test(
          error.message,
        )
      )
        return fail("The artwork changed. Refresh before checking again.", 409);
      return fail(
        "Could not save the report. Verify migration 005 and retry.",
        503,
      );
    }
    return json({ id: data, overall: report.overall });
  } catch {
    return fail(
      "Could not check the saved extraction and original. Refresh and retry.",
      503,
    );
  }
}
