// Synthetic challenge QA only. Never used by the web app, fixtures or submission CSV.
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
const src = readFileSync("tests/fixtures/artworks/A01_Red_Vine_Face_Serum.png");
const digest = (data) => createHash("sha256").update(data).digest("hex");
if (
  digest(src) !==
  "f7b4074ad5f9f1f0ec13e6d853ca53e3fed3e865ec55ba2adcd26450019f9b1e"
)
  throw Error("Expected the unchanged A01 challenge PNG.");
// Replace only the batch line with adjacent blank pixels inside the same box.
const left = 667,
  top = 349,
  width = 164,
  height = 20;
const blank = await sharp(src)
  .extract({ left: 904, top, width, height })
  .png()
  .toBuffer();
const out = await sharp(src)
  .composite([{ input: blank, left, top }])
  .png()
  .toBuffer();
if (digest(src) === digest(out)) throw Error("The output did not change");
mkdirSync(".local", { recursive: true });
const dest = ".local/carton-trial.png";
writeFileSync(dest, out);
console.log(dest, digest(out));
console.log(
  "Choose P1 on a separate test draft. Check the original, confirm the missing batch field and expect rule 1.5. A repeated upload may reuse the extraction.",
);
