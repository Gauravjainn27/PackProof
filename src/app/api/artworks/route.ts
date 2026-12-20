import { randomUUID } from "node:crypto";
import { allowWrite, identify, json, fail } from "@/lib/auth";
import { mayCreate, createInput } from "@/lib/access";
import { listArtworks } from "@/lib/data";
import { backend } from "@/lib/session";
export async function GET() {
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  try {
    return json(await listArtworks(a.profile));
  } catch {
    return fail("Could not load the review queue.", 503);
  }
}
export async function POST(req: Request) {
  if (!allowWrite(req)) return fail("Invalid request origin or format.", 403);
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  if (!mayCreate(a.profile))
    return fail("Only a designer can start an artwork record.", 403);
  const parsed = createInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return fail(
      "Select a product and enter a title of 3 to 100 characters.",
      400,
    );
  try {
    const db = backend();
    const { data: product, error: readError } = await db
      .from("products")
      .select("id")
      .eq("id", parsed.data.productId)
      .maybeSingle();
    if (readError) throw readError;
    if (!product)
      return fail("This product is unavailable. Refresh the master list.", 400);
    const { data, error } = await db
      .from("artworks")
      .insert({
        title: parsed.data.title,
        product_id: product.id,
        artwork_code: "PP-" + randomUUID().slice(0, 8).toUpperCase(),
        created_by: a.profile.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    return json({ id: data.id }, 201);
  } catch {
    return fail(
      "Could not confirm creation. Check the queue before trying again.",
      503,
    );
  }
}
