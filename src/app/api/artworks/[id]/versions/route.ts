import { randomUUID } from "node:crypto";
import { z } from "zod";
import { identify, fail, json } from "@/lib/auth";
import { trustedOrigin, mayCreate } from "@/lib/access";
import { backend } from "@/lib/session";
import { readUpload, inspectFile, InvalidFile } from "@/lib/artwork-file";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const h = request.headers;
  if (!trustedOrigin(h.get("origin"), h.get("host")))
    return fail("Invalid origin.", 403);
  const a = await identify(true);
  if (!a.ok) return fail(a.error, a.status);
  if (!mayCreate(a.profile))
    return fail("Only a designer can upload artwork.", 403);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail("Invalid artwork.", 400);
  try {
    const db = backend();
    const { data: art, error: read } = await db
      .from("artworks")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (read) throw read;
    if (!art) return fail("Artwork unavailable.", 404);
    const bytes = await readUpload(request);
    const f = await inspectFile(
      bytes,
      h.get("x-artwork-name"),
      h.get("content-type"),
    );
    const { data: prior, error: check } = await db
      .from("artwork_versions")
      .select("id,version_number")
      .eq("artwork_id", id)
      .eq("file_sha256", f.hash)
      .maybeSingle();
    if (check) throw check;
    if (prior)
      return json(
        {
          error:
            "These exact bytes already exist as v" + prior.version_number + ".",
          versionId: prior.id,
        },
        409,
      );
    const path = id + "/" + randomUUID() + "." + f.ext;
    const bucket = db.storage.from("artwork-files");
    const { error: write } = await bucket.upload(path, bytes, {
      contentType: f.mime,
      upsert: false,
      cacheControl: "0",
    });
    if (write)
      return fail(
        "Private storage failed. Check the artwork-files bucket and server configuration.",
        503,
      );
    const { data, error } = await db.rpc("create_version", {
      p_artwork: id,
      p_actor: a.profile.id,
      p_storage_path: path,
      p_file_name: f.name,
      p_sha256: f.hash,
      p_bytes: bytes.length,
      p_width: f.width,
      p_height: f.height,
    });
    if (error) {
      // A raised SQL exception rolls back. An ambiguous network failure could have committed.
      if (error.code === "P0001" || /^23...$/.test(error.code)) {
        const { error: cleanup } = await bucket.remove([path]);
        if (cleanup) console.warn("Private object cleanup required", path);
        if (error.message.includes("DUPLICATE_UPLOAD"))
          return fail(
            "Duplicate upload. Refresh to see the saved version.",
            409,
          );
        if (error.message.includes("FORBIDDEN_ROLE"))
          return fail("Upload no longer permitted.", 403);
      } else console.warn("Reconcile storage object before cleanup", path);
      throw error;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.id) throw Error();
    return json({ id: row.id, version: row.version_number }, 201);
  } catch (e) {
    if (e instanceof InvalidFile) return fail(e.message, e.status);
    return fail(
      "Could not confirm upload. Refresh version history before retrying.",
      503,
    );
  }
}
