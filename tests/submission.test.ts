import {it,expect} from "vitest";
import {checkSubmission} from "../src/domain/compliance/submission";
const csv = ["artwork,error_type,detail",...Array.from({length:12},(_,i)=>"A"+String(i+1).padStart(2,"0")+",NONE,")].join("\n");
it("checks structure independently from expected results",()=>{
  expect(checkSubmission(csv.replace("A01,NONE,", 'A01,MRP_MISMATCH,"Rule 1.3, price"'))).toEqual([]);
});
it("catches v2, missing artwork, duplicate rows, mixed NONE and absent rule",()=>{
  const errors=checkSubmission(csv.replace("A02,","A02_v2,")+"\nA01,ISSUE,no rule\nA01,NONE,");
  for(const term of ["Malformed","Missing A02","Duplicate","NONE mixed","Missing rule"])expect(errors.join(" ")).toContain(term);
});
