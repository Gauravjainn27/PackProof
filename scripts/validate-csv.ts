import {existsSync,readFileSync} from "node:fs";
import {checkSubmission} from "../src/domain/compliance/submission";
const path="output/check_results.csv";
const errors=existsSync(path) ? checkSubmission(readFileSync(path,"utf8")) : ["Missing "+path+". Generate the report first."];
if(errors.length){
  console.error(errors.join("\n"));
  process.exitCode=1;
} else console.log("CSV structure passes. Verify problem accuracy against the artwork separately.");
