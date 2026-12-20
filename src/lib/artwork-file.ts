import sharp from "sharp";
import { createHash } from "node:crypto";
export const limit = 4 * 1024 * 1024;
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export class InvalidFile extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message);
  }
}
const tooBig = () => new InvalidFile("Choose a file up to 4 MiB.", 413);
export async function readUpload(req: Request) {
  if (Number(req.headers.get("content-length")) > limit) throw tooBig();
  if (!req.body) throw new InvalidFile("Empty upload.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}
export const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");
export function sniff(b: Buffer): ImageMime {
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a")
    return "image/png";
  if (b.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (
    b.toString("latin1", 0, 4) === "RIFF" &&
    b.toString("latin1", 8, 12) === "WEBP"
  )
    return "image/webp";
  throw new InvalidFile("Only PNG, JPEG and WebP images are supported.", 415);
}
export async function inspectFile(
  data: Buffer,
  encoded: string | null,
  type: string | null,
) {
  if (data.length > limit) throw tooBig();
  if (!data.length) throw new InvalidFile("Empty file.");
  let name = "";
  try {
    name = decodeURIComponent(encoded ?? "").trim();
  } catch {}
  if (
    !name ||
    name.length > 180 ||
    /[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)
  )
    throw new InvalidFile("Use a short, plain filename without paths.", 400);
  const mime = sniff(data);
  const ext = mime.slice(6);
  const suffix = name.split(".").pop()?.toLowerCase();
  if (
    !name.includes(".") ||
    (suffix === "jpg" ? "jpeg" : suffix) !== ext ||
    type !== mime
  )
    throw new InvalidFile(
      "The filename, file type and image bytes must agree.",
      415,
    );
  try {
    const input = sharp(data, {
      limitInputPixels: 20000000,
      failOn: "warning",
    });
    const m = await input.metadata();
    if (
      m.format !== ext ||
      (m.pages ?? 1) > 1 ||
      (m.orientation ?? 1) !== 1 ||
      (mime === "image/png" && isAnimatedPng(data))
    )
      throw Error();
    // Force a full decode, including the final scanline. Store the original bytes.
    await input.raw().toBuffer();
    return {
      name,
      mime,
      ext,
      width: m.width,
      height: m.height,
      hash: digest(data),
    };
  } catch {
    throw new InvalidFile(
      "Export a complete, upright, still image up to 20 megapixels.",
    );
  }
}
function isAnimatedPng(b: Buffer) {
  for (let i = 8; i + 12 <= b.length; i += 12 + b.readUInt32BE(i)) {
    const chunk = b.toString("latin1", i + 4, i + 8);
    if (chunk === "acTL") return true;
    if (chunk === "IDAT") break;
  }
  return false;
}
