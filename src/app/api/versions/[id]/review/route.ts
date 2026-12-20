import { z } from "zod";
import { allowWrite, fail, identify, json } from "@/lib/auth";
import { backend } from "@/lib/session";
import { reviewInput, reviewError } from "@/lib/review";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!allowWrite(req)) return fail("Invalid origin or request format.", 403);
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  const { id } = await params;
  const input = reviewInput.safeParse(await req.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !input.success)
    return fail(
      "Check the action, report, step and comment. Rejection requires a reason.",
      400,
    );
  const x = input.data;
  if ((x.action === "SUBMIT") !== (a.profile.role === "DESIGNER"))
    return fail("This action is unavailable for your role.", 403);
  try {
    const { data, error } = await backend().rpc("apply_review", {
      p_version: id,
      p_actor: a.profile.id,
      p_report: x.report,
      p_step: x.step,
      p_action: x.action,
      p_comment: x.action === "SUBMIT" ? null : x.comment || null,
    });
    if (error) return fail(...reviewError(error.message));
    if (!data?.status) throw Error();
    return json(data);
  } catch {
    return fail(...reviewError(""));
  }
}
