import { z } from "zod";
import { allowWrite, identify, fail, json } from "@/lib/auth";
import { mayCreate } from "@/lib/access";
import { backend } from "@/lib/session";
import { getOriginal } from "@/lib/private-files";
import { recipe } from "@/lib/extraction-config";
import { extractOnce, type ExtractionOutcome } from "@/services/vision/gemini";
export const maxDuration = 120;
export const runtime = "nodejs";
const messages: Record<string, string> = {
  BAD_OUTPUT:
    "Gemini returned incomplete or invalid data. Review the original and retry.",
  RATE_LIMITED: "Gemini quota reached. Check AI Studio before retrying.",
  TIMEOUT: "The model timed out. The saved version is safe.",
  STORAGE: "Could not verify the original file. Check private storage.",
  CONFIG: "Set GEMINI_API_KEY and restart Next.js.",
  UNAVAILABLE: "Gemini unavailable. Check the key, model ID and network.",
};
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!allowWrite(req)) return fail("Invalid origin or format.", 403);
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  if (!mayCreate(a.profile))
    return fail("Only a designer can start extraction.", 403);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail("Invalid version.", 400);
  const config = recipe();
  if (!config.p_model)
    return fail("Set GEMINI_MODELS and restart Next.js.", 503);
  try {
    const db = backend();
    const args = { p_version: id, p_actor: a.profile.id };
    const { data: claim, error } = await db.rpc("claim_extraction", {
      ...args,
      ...config,
    });
    if (error) {
      if (error.message.includes("VERSION_CLOSED"))
        return fail("Version closed. Refresh the page.", 409);
      if (error.message.includes("VERSION_NOT_FOUND"))
        return fail("Version unavailable.", 404);
      if (error.message.includes("FORBIDDEN_ROLE"))
        return fail("Access denied.", 403);
      throw error;
    }
    if (claim.kind === "BUSY")
      return fail(
        "This image is being read. Refresh shortly, or retry after three minutes.",
        409,
      );
    if (["CACHE", "EXISTING"].includes(claim.kind))
      return json({ source: claim.kind });
    if (claim.kind !== "FRESH" || !claim.run_id) throw Error();
    let result: ExtractionOutcome | undefined;
    let problem: string | null = "CONFIG";
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      problem = "STORAGE";
      try {
        const original = await getOriginal(id);
        if (original) {
          problem = "UNAVAILABLE";
          result = await extractOnce({
            apiKey,
            modelId: config.p_model,
            image: original.bytes,
            mimeType: original.mime,
            timeoutMs: 75000,
          });
          problem = result.ok ? null : result.failure.kind;
        }
      } catch {
        /* Keep provider details out of API responses and audit history. */
      }
    }
    const { data: saved, error: write } = await db.rpc("finish_extraction", {
      ...args,
      p_run: claim.run_id,
      p_result: result?.ok ? result.extraction : null,
      p_raw: result?.ok ? result.raw : null,
      p_usage: result?.ok ? result.usage : null,
      p_error: problem,
    });
    if (write || saved !== true) throw Error();
    if (problem)
      return fail(
        messages[problem] || messages.UNAVAILABLE,
        problem === "RATE_LIMITED" ? 429 : problem === "BAD_OUTPUT" ? 422 : 503,
      );
    return json({ source: "FRESH" });
  } catch {
    return fail(
      "Could not confirm extraction. Refresh and check migration 004. A stuck attempt unlocks on retry after three minutes.",
      503,
    );
  }
}
