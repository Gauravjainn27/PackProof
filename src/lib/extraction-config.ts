import "server-only";
import { PREPROCESS_VERSION } from "@/services/vision/gemini";
import { PROMPT_VERSION } from "@/services/vision/prompt";
import { SCHEMA_VERSION } from "@/services/vision/schema";
export function recipe() {
  return {
    p_model: process.env.GEMINI_MODELS?.split(",")[0].trim() || "",
    p_prompt: PROMPT_VERSION,
    p_schema: SCHEMA_VERSION,
    p_prep: PREPROCESS_VERSION,
  };
}
