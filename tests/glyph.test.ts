import { describe, it, expect } from "vitest";
import sharp from "sharp";

import { measureGlyphHeight } from "../src/domain/measure/glyph";
import { decideLegibility } from "../src/domain/compliance/legibility";

// Four pixel capitals and digits. A tiny SVG <text> can merge into one blob
// or disappear depending on font fallback and rasterisation on the host.
// Keep one blank column between glyphs, even at the smallest scale.
const letters: Record<string, string[]> = {
  M: ["10001", "11011", "10101", "10001"],
  R: ["110", "101", "110", "101"],
  P: ["111", "101", "111", "100"],
  " ": ["00", "00", "00", "00"],
  "4": ["101", "101", "111", "001"],
  "9": ["111", "101", "111", "001"],
  A: ["010", "101", "111", "101"],
  Q: ["0110", "1001", "1010", "0111"],
  U: ["101", "101", "101", "111"],
};

async function textImage(text: string, scale: number) {
  const width = 200, height = 40;
  const pixels = Buffer.alloc(width * height, 240);
  let left = 8;
  for (const char of text) {
    const rows = letters[char];
    for (const [y, row] of rows.entries()) {
      for (const [x, bit] of [...row].entries()) {
        if (bit === "0") continue;
        for (let dy = 0; dy < scale; dy++) {
          const start = (10 + y * scale + dy) * width + left + x * scale;
          pixels.fill(32, start, start + scale);
        }
      }
    }
    left += (rows[0].length + 1) * scale;
  }
  return sharp(pixels, { raw: { width, height, channels: 1 } }).png().toBuffer();
}

const full = { left: 0, top: 0, width: 200, height: 40 };

describe("glyph height measurement", () => {
  it("scales with the font size, like for like", async () => {
    const small = await measureGlyphHeight(await textImage("MRP 449", 2), full);
    const large = await measureGlyphHeight(await textImage("MRP 449", 4), full);
    expect(small).toMatchObject({ heightPx: 8, glyphsUsed: 6 });
    expect(large).toMatchObject({ heightPx: 16, glyphsUsed: 6 });
  });
  it("does not depend on how loose the box is", async () => {
    const img = await textImage("MRP 449", 3);
    const tight = await measureGlyphHeight(img, { left: 8, top: 10, width: 84, height: 12 });
    const loose = await measureGlyphHeight(img, full);
    expect(tight).toMatchObject({ heightPx: 12, glyphsUsed: 6 });
    expect(loose).toEqual(tight);
  });
  it("a tiny MRP against normal ingredient text lands in FAIL", async () => {
    const mrp = await measureGlyphHeight(await textImage("MRP 449", 1), full);
    const ing = await measureGlyphHeight(await textImage("AQUA", 2), full);
    expect(mrp).toMatchObject({ heightPx: 4, glyphsUsed: 6 });
    expect(ing).toMatchObject({ heightPx: 8, glyphsUsed: 4 });
    if (!mrp || !ing) throw new Error("The pixel fixtures must both be measurable");
    expect(decideLegibility(mrp.heightPx, ing.heightPx).status).toBe("FAIL");
  });
  it("returns null for an empty region instead of guessing", async () => {
    const blank = await sharp({ create: { width: 100, height: 40, channels: 3, background: "#ffffff" } }).png().toBuffer();
    expect(await measureGlyphHeight(blank, { left: 0, top: 0, width: 100, height: 40 })).toBeNull();
  });
});

const A01 = "tests/fixtures/artworks/A01_Red_Vine_Face_Serum.png";
describe("on the supplied clean artwork A01", () => {
  it("measures MRP and ingredient text so that the clean pack does not fail", async () => {
    const ing = await measureGlyphHeight(A01, { left: 650, top: 165, width: 490, height: 20 });
    const mrp = await measureGlyphHeight(A01, { left: 650, top: 330, width: 490, height: 20 });
    expect(ing!.heightPx).toBe(7);
    expect(mrp!.heightPx).toBe(11);
    expect(decideLegibility(mrp!.heightPx, ing!.heightPx).status).toBe("PASS");
  });
  it("A11: the tiny MRP line is a clear FAIL against the same ingredient text", async () => {
    const A11 = A01.replace("A01_", "A11_");
    const ing = await measureGlyphHeight(A11, { left: 650, top: 165, width: 490, height: 20 });
    const mrp = await measureGlyphHeight(A11, { left: 668, top: 335, width: 52, height: 11 }, 1);
    expect(mrp!.heightPx).toBe(4);
    expect(decideLegibility(mrp!.heightPx, ing!.heightPx).status).toBe("FAIL");
  });
});
