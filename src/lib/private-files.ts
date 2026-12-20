import "server-only";
import { backend } from "./session";
import { limit, digest, sniff } from "./artwork-file";
export async function getOriginal(id: string) {
  const db = backend();
  const { data: v, error } = await db
    .from("artwork_versions")
    .select("storage_path,file_sha256,file_bytes")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!v) return null;
  const { data, error: read } = await db.storage
    .from("artwork-files")
    .download(v.storage_path);
  if (read || !data || data.size !== v.file_bytes || data.size > limit)
    throw Error("File unavailable");
  const bytes = Buffer.from(await data.arrayBuffer());
  if (digest(bytes) !== v.file_sha256) throw Error("Wrong bytes");
  return { bytes, mime: sniff(bytes) };
}
