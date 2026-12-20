import { describe, it, expect } from "vitest";
import sharp from "sharp";

import { measureGlyphHeight } from "../src/domain/measure/glyph";
import { decideLegibility } from "../src/domain/compliance/legibility";

async function textImage(text: string, fontSize: number, w = 600, h = 60) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="#f4efe6"/>
    <text x="8" y="${h - 14}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" fill="#222">${text}</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

describe("glyph height measurement", () => {
  it("scales with the font size, like for like", async () => {
    const small = await measureGlyphHeight(await textImage("MRP 449 NET QTY 30 ML", 12), { left: 0, top: 0, width: 600, height: 60 });
    const large = await measureGlyphHeight(await textImage("MRP 449 NET QTY 30 ML", 24), { left: 0, top: 0, width: 600, height: 60 });
    expect(small).not.toBeNull();
    expect(large).not.toBeNull();
    const ratio = large!.heightPx / small!.heightPx;
    expect(ratio).toBeGreaterThan(1.8);
    expect(ratio).toBeLessThan(2.2);
  });
  it("does not depend on how loose the box is", async () => {
    const img = await textImage("MRP 449 NET QTY 30 ML", 16);
    const tight = await measureGlyphHeight(img, { left: 5, top: 15, width: 300, height: 30 });
    const loose = await measureGlyphHeight(img, { left: 0, top: 0, width: 600, height: 60 });
    expect(Math.abs(tight!.heightPx - loose!.heightPx)).toBeLessThanOrEqual(1);
  });
  it("a tiny MRP against normal ingredient text lands in FAIL", async () => {
    const mrp = await measureGlyphHeight(await textImage("MRP 449", 6, 200, 30), { left: 0, top: 0, width: 200, height: 30 });
    const ing = await measureGlyphHeight(await textImage("AQUA GLYCERIN ZINC PCA", 13, 400, 40), { left: 0, top: 0, width: 400, height: 40 });
    expect(decideLegibility(mrp!.heightPx, ing!.heightPx).status).toBe("FAIL");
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
