// Replay the raw saved model response locally. No API calls, manual edits or absence confirmations.
import { inspect } from "../src/domain/compliance/inspect";
import { products as master } from "./pack-input";
import {readFileSync,readdirSync,existsSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import Papa from "papaparse";
import {ExtractionSchema} from "../src/services/vision/schema";
import {checkA07} from "./a07-checks";
import { productLines } from "../src/domain/compliance/printed-labels";
import { matchProduct } from "../src/domain/compliance/matching";
const dir=".local/spike";
const files=existsSync(dir)?readdirSync(dir).filter(f=>/^A07-\d+\.json$/.test(f)).sort():[];
const source=files.at(-1);
if(!source) {
  console.error("No saved A07 extraction. First run npm.cmd run spike -- --live A07 and verify it succeeded.");
  process.exit(1);
}
const path=dir+"/"+source;
const r=JSON.parse(readFileSync(path,"utf8"));
const image=readFileSync("tests/fixtures/artworks/A07_10pct_Niacinamide_Face_Serum.png");
if(r.id!=="A07" || r.ok!==true || createHash("sha256").update(image).digest("hex")!==r.sha256) throw new Error("Result does not match this A07 file.");
const e=ExtractionSchema.parse(JSON.parse(r.raw));
if(JSON.stringify(e)!==JSON.stringify(ExtractionSchema.parse(r.extraction))) throw new Error("Stored extraction differs from the saved raw response. Review the original file.");
const rows=checkA07(e);
const count=rows.filter(x=>x.kept).length;
const products=Papa.parse<Record<string,string>>(readFileSync("tests/fixtures/product_master.csv","utf8"),{header:true,skipEmptyLines:true}).data
  .map(p=>({product_code:p.product_code,product_name:p.product_name,variant:p.variant,net_quantity:p.net_quantity,
    ingredients_in_order:p.ingredients_in_order.split(";").map(x=>x.trim())}));
const match=matchProduct({productName:productLines(e)[0]?.text,variant:e.variant.occurrences[0]?.text,
  ingredients:e.ingredients_block.items_in_printed_order,netQuantityTexts:e.net_quantity.occurrences.map(o=>o.text)},products);
const result=match.status+" / "+(match.best?.product_code??"no candidate");
console.log("Saved result",source,r.at,r.modelId,r.elapsedMs+" ms");
console.log("A07 transcription:",count+"/3 reference spellings preserved");
for(const x of rows) console.log(x.kept?"KEPT":"CHECK",x.label,x.printed||"(missing)");
console.log("Master suggestion",result,"(expected P3)");
const target = master.find(p => p.product_code === "P3")!;
const report = await inspect(e, target, image);
console.log("Offline replay against P3:",report.checks.length,"checks, no manual confirmations");
for(const f of report.findings) console.log(f.status, f.rules.join("/"), f.kind);
console.log("Measured pixels", JSON.stringify(report.measurements));
const esc=(v:unknown)=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function box(b:number[],label:string,tone:string){
  const [y,x,bottom,right]=b;
  return '<rect x="'+x+'" y="'+y+'" width="'+(right-x)+'" height="'+(bottom-y)+'" stroke="'+tone+'" fill="'+tone+'" fill-opacity=".07" stroke-width="2"><title>'+esc(label)+'</title></rect>';
}
const boxes=[
 ...e.product_name.occurrences.map(o=>box(o.box_2d,o.text,"#245dad")),
 ...e.section_headings.map(o=>box(o.box_2d,o.text,"#a74613")),
 e.ingredients_block.box_2d?box(e.ingredients_block.box_2d,"Ingredient block","#04785c"):""
].join("");
const cards=rows.map(x=>'<article><strong>'+x.label+'</strong><span class="'+(x.kept?"yes":"no")+'">'+(x.kept?"Kept":"Check")+'</span><p>Expected <b>'+x.expected+'</b></p><div>'+esc(x.printed||"No matching field or panel")+'</div></article>').join("");
const header=[r.modelId,r.at,String(r.elapsedMs)+" ms",source].map(esc).join(" &nbsp; / &nbsp; ");
const checkCards = report.findings.map(f => '<article><strong>'+esc(f.status)+' / '+esc(f.rules.join(" + "))+'</strong><p>'+esc(f.detail)+'</p></article>').join("");
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;"><title>PackProof | A07 review</title><style>'+
'body{background:#f6f6f1;color:#18322f;font:15px/1.5 system-ui;margin:3vw auto;width:94%;max-width:1500px}h1{letter-spacing:-1px;margin:6px 0}p,small{color:#52635f}main{display:grid;grid-template-columns:minmax(0,2.5fr) minmax(300px,1fr);gap:24px;margin-top:20px}section{position:relative}img{display:block;width:100%}svg{position:absolute;inset:0;width:100%;height:100%}article,aside{background:white;border:1px solid #d7dfd8;border-radius:12px;padding:16px;margin-bottom:12px;overflow-wrap:anywhere}span{float:right;border-radius:6px;padding:1px 7px;font-size:13px}.yes{color:#125342;background:#def4e9}.no{color:#8c3200;background:#ffebcc}article p{margin:8px 0 3px;font-size:13px}input:not(:checked)~section svg{display:none}label{cursor:pointer}section{margin-top:10px}summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:850px){main{display:block}}</style>'+
'<header><strong>PACKPROOF &nbsp; / &nbsp; TRANSCRIPTION TEST</strong><h1>A07 &nbsp; '+count+' of 3 spellings preserved</h1><small>'+header+'</small></header><main><div><input id="draw" type="checkbox" checked> <label for="draw">Show model regions</label> &nbsp; <b style="color:#245dad">Product</b> / <b style="color:#04785c">Ingredients</b> / <b style="color:#a74613">Headings</b><section><img alt="Original A07 front and back panels" src="data:image/png;base64,'+image.toString("base64")+'"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none">'+boxes+'</svg></section><p>Check the box positions visually. The ingredients box covers the entire list. Use browser zoom for small print.</p></div><div>'+cards+'<aside><strong>Master suggestion</strong><p>'+esc(result)+' (expected P3)</p>Spelling preservation measures transcription only. Human sign-off is separate.</aside><h2>17 checks against P3</h2><p>Saved model output without manual confirmations.</p>'+checkCards+'<details><summary>Inspect saved fields</summary><pre>'+esc(JSON.stringify(e,null,2))+'</pre></details></div></main></html>';
writeFileSync(".local/A07-review.html",html);
console.log("Wrote .local/A07-review.html. Verify the displayed timestamp and regions manually.");
