import "server-only";
import { backend } from "./session";
import type { Artwork, Product, Profile } from "./access";
const selection =
  "id,artwork_code,title,created_at,product_id,artwork_versions(id,version_number,file_name,uploaded_at,uploaded_by,status,approval_events(step,action,actor_role,created_at,comment))";
// All six verified team roles can read the shared queue. No file paths, tokens or raw AI output.
export async function listArtworks(
  _actor: Profile,
  id?: string,
): Promise<Artwork[]> {
  let query = backend()
    .from("artworks")
    .select(selection)
    .order("created_at", { ascending: false });
  if (id) query = query.eq("id", id);
  const { data, error } = await query;
  if (error) throw new Error("Artwork query failed");
  return data as unknown as Artwork[];
}
export async function listProducts(_actor: Profile): Promise<Product[]> {
  const { data, error } = await backend()
    .from("products")
    .select(
      "id,product_code,product_name,variant,net_quantity,mrp_paise,ingredients_in_order,approved_claims",
    )
    .order("product_code");
  if (error) throw new Error("Product query failed");
  return data as Product[];
}
