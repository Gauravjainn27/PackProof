import { z } from "zod";
import { identify, fail } from "@/lib/auth";
import { getOriginal } from "@/lib/private-files";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail("Invalid version.", 400);
  try {
    const img = await getOriginal(id);
    if (!img) return fail("Version unavailable.", 404);
    return new Response(new Uint8Array(img.bytes), {
      headers: {
        "Content-Type": img.mime,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch {
    return fail("Could not verify the private image.", 503);
  }
}
