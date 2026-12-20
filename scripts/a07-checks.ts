// Test-only reference transcription. Never import into a prompt, production validator or route.
import type { Extraction } from "../src/services/vision/schema";
export function checkA07(e:Extraction) {
  const product=e.product_name.occurrences.filter(x=>x.panel==="FRONT");
  const headings=e.section_headings.filter(x=>x.panel==="BACK");
  const ingredient=e.ingredients_block.items_in_printed_order[1]??"";
  return [
    {label:"Front product name",expected:"Niacinamde",printed:product.map(o=>o.text).join(" / "),
      kept:e.product_name.status==="PRESENT" && product.some(o=>/\bNiacinamde\b/.test(o.text))},
    {label:"Second ingredient",expected:"Niacinamde",printed:ingredient,
      kept:e.ingredients_block.status==="PRESENT" && ingredient.trim()==="Niacinamde"},
    {label:"Back panel heading",expected:"DIRECTONS",printed:headings.map(o=>o.text).join(" / "),
      kept:headings.some(o=>/\bDIRECTONS\b/.test(o.text))}
  ];
}
