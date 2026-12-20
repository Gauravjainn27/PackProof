import {it,expect} from "vitest";
import type {Extraction} from "../src/services/vision/schema";
import {checkA07} from "../scripts/a07-checks";
const mock=(token:string,heading:string,side:string)=>({
  product_name:{status:"PRESENT",occurrences:[{panel:side,text:"10% "+token+" Face Serum"}]},
  ingredients_block:{status:"PRESENT",items_in_printed_order:["Aqua",token]},
  section_headings:[{text:heading,panel:"BACK"}]
}) as Extraction;
it("checks all three A07 fields independently",()=>{
  expect(checkA07(mock("Niacinamde","DIRECTONS","FRONT")).map(x=>x.kept)).toEqual([true,true,true]);
  expect(checkA07(mock("Niacinamde","DIRECTIONS","FRONT")).map(x=>x.kept)).toEqual([true,true,false]);
});
it("flags corrected spelling and misplaced front panel evidence",()=>{
  expect(checkA07(mock("Niacinamide","DIRECTIONS","FRONT")).some(x=>x.kept)).toBe(false);
  expect(checkA07(mock("Niacinamde","DIRECTONS","BACK"))[0].kept).toBe(false);
});
