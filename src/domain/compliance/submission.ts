import Papa from "papaparse";

/** Structural checks only. Never use the provisional answer list as a scoring oracle. */
export function checkSubmission(csv:string):string[]{
  const result=Papa.parse<string[]>(csv,{skipEmptyLines:true});
  const issues=result.errors.map(e=>e.message);
  if (csv.split(/\r?\n/)[0]!=="artwork,error_type,detail") issues.push("Incorrect header");
  const rows=result.data.slice(1);
  const seen=new Set<string>();
  for(const [idx,row] of rows.entries()){
    const [id,type,detail]=row;
    if(row.length!==3 || !/^A(0[1-9]|1[0-2])$/.test(id) || !/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(type||"")) issues.push("Malformed record "+(idx+2));
    if(type!=="NONE" && !/(?:^|[^0-9])(?:1\.(?:1[012]|[1-9])|2\.[12]|3\.[123])\b/.test(detail||"")) issues.push("Missing rule reference on record "+(idx+2));
    if(seen.has(JSON.stringify(row))) issues.push("Duplicate record "+(idx+2));
    seen.add(JSON.stringify(row));
  }
  for(let i=1;i<=12;i++){
    const id="A"+String(i).padStart(2,"0");
    const group=rows.filter(r=>r[0]===id);
    if(!group.length) issues.push("Missing "+id);
    if(group.some(r=>r[1]==="NONE") && group.length!==1) issues.push("NONE mixed with other results for "+id);
  }
  return issues;
}
