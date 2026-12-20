import { GoogleGenAI, ThinkingLevel, MediaResolution, ApiError } from "@google/genai";
import { EXTRACTION_PROMPT, PROMPT_VERSION } from "./prompt";
import { ExtractionSchema, SCHEMA_VERSION, extractionJsonSchema, type Extraction } from "./schema";

export const PREPROCESS_VERSION = process.env.IMAGE_PREPROCESS_VERSION || "orig-v1"; // change if you ever upscale or re-encode before sending

export type ModelFailure =
  | { kind: "RATE_LIMITED"; status: number; message: string }
  | { kind: "TIMEOUT"; message: string }
  | { kind: "UNAVAILABLE"; status: number; message: string }
  | { kind: "BAD_OUTPUT"; message: string; raw?: string };

export type ExtractionOutcome =
  | { ok: true; extraction: Extraction; raw: string; modelId: string; usage: unknown; cacheKeyParts: CacheKeyParts }
  | { ok: false; failure: ModelFailure; modelId: string };

export type CacheKeyParts = {
  provider: "google"; modelId: string; promptVersion: string; schemaVersion: string; preprocessVersion: string;
};

/** Cache key for the extraction. The verdict is never cached, only what the model saw. */
export const cacheKey = (sha256: string, p: CacheKeyParts) =>
  [sha256, p.provider, p.modelId, p.promptVersion, p.schemaVersion, p.preprocessVersion].join("|");

function classify(e: unknown): ModelFailure {
  if (e instanceof ApiError) {
    if (e.status === 429) return { kind: "RATE_LIMITED", status: 429, message: e.message };
    if (e.status >= 500 || e.status === 503) return { kind: "UNAVAILABLE", status: e.status, message: e.message };
    return { kind: "UNAVAILABLE", status: e.status, message: e.message };
  }
  if (e instanceof Error && (e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
    return { kind: "TIMEOUT", message: e.message };
  }
  return { kind: "UNAVAILABLE", status: 0, message: e instanceof Error ? e.message : String(e) };
}

/** One model, one image, one call. Throws nothing: failures come back as values so the UI can show a retry state. */
export async function extractOnce(opts: {
  apiKey: string; modelId: string; image: Buffer; mimeType: "image/png" | "image/jpeg" | "image/webp";
  timeoutMs?: number; thinking?: ThinkingLevel;
}): Promise<ExtractionOutcome> {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions: {retryOptions: {attempts: 1}} });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 90_000);
  try {
    const res = await ai.models.generateContent({
      model: opts.modelId,
      contents: [{
        role: "user",
        parts: [
          { text: EXTRACTION_PROMPT },
          { inlineData: { mimeType: opts.mimeType, data: opts.image.toString("base64") } },
        ],
      }],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: extractionJsonSchema(),
        temperature: 0,
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        // Only send thinking controls if the chosen model supports them.
        ...(opts.thinking ? { thinkingConfig: { thinkingLevel: opts.thinking } } : {}),
        abortSignal: controller.signal,
      },
    });
    const raw = res.text ?? "";
    let json: unknown;
    try { json = JSON.parse(raw); } catch {
      return { ok: false, modelId: opts.modelId, failure: { kind: "BAD_OUTPUT", message: "Model did not return JSON", raw } };
    }
    const parsed = ExtractionSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, modelId: opts.modelId, failure: { kind: "BAD_OUTPUT", message: parsed.error.message.slice(0, 500), raw } };
    }
    return {
      ok: true, extraction: parsed.data, raw, modelId: opts.modelId, usage: res.usageMetadata ?? null,
      cacheKeyParts: { provider: "google", modelId: opts.modelId, promptVersion: PROMPT_VERSION,
        schemaVersion: SCHEMA_VERSION, preprocessVersion: PREPROCESS_VERSION },
    };
  } catch (e) {
    return { ok: false, modelId: opts.modelId, failure: classify(e) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tries each model in order. A rate limit or outage on one model moves on to the next;
 * bad output on the first model also moves on. Same provider, same key, same project.
 */
export async function extractWithFallback(opts: {
  apiKey: string; models: string[]; image: Buffer; mimeType: "image/png" | "image/jpeg" | "image/webp";
}): Promise<{ outcome: ExtractionOutcome; attempts: ExtractionOutcome[] }> {
  if (!opts.models.length) throw new Error("Configure at least one model");
  const attempts: ExtractionOutcome[] = [];
  for (const modelId of opts.models) {
    const outcome = await extractOnce({ ...opts, modelId });
    attempts.push(outcome);
    if (outcome.ok) return { outcome, attempts };
  }
  return { outcome: attempts[attempts.length - 1], attempts };
}
