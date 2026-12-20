import {readFileSync, mkdirSync, writeFileSync} from "node:fs";
import {buildProductSeedSql} from "../src/domain/seed";
const sql = buildProductSeedSql(readFileSync("tests/fixtures/product_master.csv","utf8"));
mkdirSync(".local",{recursive:true});
writeFileSync(".local/products.sql",sql);
console.log("Wrote .local/products.sql. Review it and run it after the two migrations in a fresh project.");
