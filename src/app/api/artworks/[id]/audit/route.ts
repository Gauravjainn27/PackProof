import { z } from "zod";
import { fail, identify, json } from "@/lib/auth";
import { backend } from "@/lib/session";
import { auditSchema } from "@/lib/review";
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail("Invalid artwork.", 400);
  try {
    const { data, error } = await backend().rpc("verify_review_history", {
      p_artwork: id,
    });
    if (error?.message.includes("ARTWORK_NOT_FOUND"))
      return fail("Artwork unavailable.", 404);
    if (error) throw Error();
    return json(auditSchema.parse(data));
  } catch {
    return fail(
      "Verification unavailable. Check migration 006 and try again.",
      503,
    );
  }
}
