import {existsSync} from "node:fs";
if (!existsSync(".env.local")) {
  console.error(existsSync(".env.local.txt") ? "Rename .env.local.txt to .env.local" : "Create .env.local from .env.example first.");
  process.exit(1);
}
for (const key of ["GEMINI_API_KEY","GEMINI_MODELS","GOOGLE_API_KEY","GOOGLE_GENAI_USE_VERTEXAI"]) {
  if(process.env[key]!==undefined) console.warn("Existing shell setting:",key,". Check for conflicting configuration.");
}
process.loadEnvFile(".env.local");
const key=process.env.GEMINI_API_KEY?.trim();
const model=process.env.GEMINI_MODELS?.split(",")[0]?.trim()||"";
const valid=Boolean(key && key.length>15 && !/placeholder|your_|paste_|[<>]/i.test(key));
const modelOk=/^gemini-[a-z0-9.-]+$/i.test(model);
console.log("API key:",valid?"present (hidden)":"missing or looks like a placeholder");
console.log("First model:",modelOk?model:"missing or unexpected format");
console.log("Offline check only. No request was sent. Key validity and quota are still untested.");
if(!valid || !modelOk) process.exitCode=1;
