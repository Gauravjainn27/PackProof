import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import sharp from "sharp";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const {extractOnce} = await import("../src/services/vision/gemini");
const {extractionJsonSchema} = await import("../src/services/vision/schema");
const args = process.argv.slice(2);
const live = args.includes("--live");
const ids = new Set(args.filter(a=>a!=="--live"));
if(!ids.size) for (const id of ["A07","A11","A04","A01"]) ids.add(id);
const dir="tests/fixtures/artworks";
const files = readdirSync(dir);
const inputs = [...ids].map(id => {
  const name = files.find(f=>f.startsWith(id+"_") && f.split("_").slice(0,f.includes("_v2_")?2:1).join("_")===id);
  if (!name) throw new Error("Expected an artwork ID such as A01, A02_v2 or A07.");
  const image=readFileSync(dir+"/"+name);
  const sha256=createHash("sha256").update(image).digest("hex");
  return {id,image,sha256};
});
const modelId=process.env.GEMINI_MODELS?.split(",")[0]?.trim();
const apiKey=process.env.GEMINI_API_KEY?.trim();
if(live && (!modelId || !apiKey)) throw new Error("Set GEMINI_API_KEY and GEMINI_MODELS in .env.local first.");
console.log(live ? "LIVE. First configured model only, one attempt per input until failure." : "DRY RUN. No AI requests or saved results.");
console.log("JSON schema bytes",Buffer.byteLength(JSON.stringify(extractionJsonSchema())));
for(const {id,image,sha256} of inputs){
  const {width,height} = await sharp(image).metadata();
  console.log(id,width,height,sha256.slice(0,12));
  if(!live)continue;
  const start=Date.now();
  const result=await extractOnce({image,apiKey:apiKey!,modelId:modelId!,mimeType:"image/png"});
  const elapsedMs=Date.now()-start;
  if(!result.ok){
    const f=result.failure;
    console.error(id,f.kind,"status" in f ? f.status : "",elapsedMs,"ms");
    if(f.kind==="BAD_OUTPUT")console.error(f.message);
    else if("status" in f) console.error("Check model availability, quota and supported generation options in AI Studio.");
    process.exitCode=1;
    break;
  }
  const path=".local/spike/"+id+"-"+start+".json";
  mkdirSync(".local/spike",{recursive:true});
  writeFileSync(path,JSON.stringify({id,sha256,elapsedMs,at:new Date().toISOString(),...result},null,2));
  const e=result.extraction;
  console.log(path,elapsedMs,"ms",result.modelId,result.usage);
  console.log("Product",e.product_name.occurrences.map(o=>o.text),"Headings",e.section_headings.map(o=>o.text));
  console.log("Ingredients",e.ingredients_block.items_in_printed_order,"Claims",e.claims.map(o=>o.text));
  console.log("Price",e.mrp,"Tax",e.tax_phrase);
}
