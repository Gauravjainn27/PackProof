import sharp from "sharp";

export type PixelBox = { left: number; top: number; width: number; height: number };
export type GlyphMeasurement = {
  heightPx: number;        // median height of capital-or-digit sized glyphs
  glyphsUsed: number;
  glyphsSeen: number;
};

/** Otsu threshold on a 256-bin histogram. */
function otsu(hist: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/**
 * Measures how tall the printed glyphs are inside a box. The model's box only LOCATES the text;
 * the height comes from the ink pixels, so the number does not depend on how loosely the box was drawn.
 * Only glyphs near the tallest class (capitals, digits, ascenders) are counted, so MRP digits and
 * ingredient text are compared like for like.
 */
export async function measureGlyphHeight(image: Buffer | string, box: PixelBox, pad = 2, tallFraction = 0.7): Promise<GlyphMeasurement | null> {
  const meta = await sharp(image).metadata();
  const W = meta.width!, H = meta.height!;
  const left = Math.max(0, box.left - pad), top = Math.max(0, box.top - pad);
  const width = Math.min(W - left, box.width + 2 * pad), height = Math.min(H - top, box.height + 2 * pad);
  if (width < 3 || height < 3) return null;

  const { data, info } = await sharp(image)
    .extract({ left, top, width, height }).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;

  const hist = new Array<number>(256).fill(0);
  for (const v of data) hist[v]++;
  const t = otsu(hist, data.length);
  let dark = 0;
  for (const v of data) if (v <= t) dark++;
  const inkIsDark = dark <= data.length - dark;          // ink is the minority class
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) ink[i] = (inkIsDark ? data[i] <= t : data[i] > t) ? 1 : 0;

  // 8-connected components with an explicit stack
  const seen = new Uint8Array(w * h);
  const comps: { w: number; h: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue;
    let minX = w, maxX = 0, minY = h, maxY = 0;
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p / w) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    comps.push({ w: maxX - minX + 1, h: maxY - minY + 1 });
  }

  // Drop specks, and merged blobs or rules (much wider than tall)
  const glyphs = comps.filter((c) => c.h >= 2 && c.w <= 2.5 * c.h);
  if (glyphs.length < 3) return null;
  const heights = glyphs.map((c) => c.h).sort((a, b) => a - b);
  const p90 = percentile(heights, 0.9);
  const tall = heights.filter((x) => x >= tallFraction * p90 && x <= 1.4 * p90);
  const median = tall[Math.floor(tall.length / 2)];
  return { heightPx: median, glyphsUsed: tall.length, glyphsSeen: glyphs.length };
}
