import sharp from "sharp";
import { productLines, prefixChecks, validPrefixes, type Prefix } from "./printed-labels";
import {
  toNormalisedBox,
  toPixelBox,
  type Extraction,
} from "../../services/vision/schema";
import type { Product } from "../../lib/access";
import { measureGlyphHeight } from "../measure/glyph";
import { decidePackageLegibility } from "./legibility";
import { evaluateClaim } from "./claims";
import { checkIngredients } from "./ingredients";
import { levenshtein, normalizeText as norm } from "./normalize";
import { compareNetQuantity } from "./quantity";
import { compareMrp, isNextTo, hasTaxPhrase } from "./mrp";
import {
  declarations,
  keys,
  ruleNames,
  missingFields,
  type Evidence,
  type Field,
  type Finding,
  type Report,
} from "./report";

function monthYear(t: string) {
  return /\b(?:(?:0?[1-9]|1[0-2])[\s./-]+[12]\d{3}|[12]\d{3}[\s./-]+(?:0?[1-9]|1[0-2])|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s,./-]+[12]\d{3})\b/i.test(
    t,
  );
}
const headings = [
  "directions",
  "directions for use",
  "how to use",
  "usage",
  "ingredients",
  "ingredient list",
  "key ingredients",
  "caution",
  "cautions",
  "warning",
  "warnings",
  "precautions",
  "storage",
  "customer care",
  "manufactured by",
  "marketed by",
  "net quantity",
  "net qty",
  "mrp",
  "expiry",
  "manufacturing date",
  "batch no",
  "use before",
];
function near(a: string, b: string) {
  return (
    Math.min(a.length, b.length) >= 5 &&
    levenshtein(a, b) <= (b.length >= 12 ? 2 : 1) &&
    a.replace(/\D/g, "") === b.replace(/\D/g, "")
  );
}

export async function inspect(
  e: Extraction,
  p: Product,
  image: Buffer,
  confirmations: readonly string[] = [],
  verifiedPrefixes: readonly Prefix[] = [],
): Promise<Report> {
  const confirmed = missingFields(e).filter((k) => confirmations.includes(k));
  if (confirmed.length !== confirmations.length)
    throw Error("Invalid absence confirmation");
  if (!validPrefixes(e, verifiedPrefixes)) throw Error("Invalid label confirmation");
  const possible = prefixChecks(e);
  const findings: Finding[] = [];
  const skip = new Set<string>();
  function add(
    rule: string | string[],
    kind: string,
    detail: string,
    evidence: Evidence[] = [],
    review = false,
  ) {
    const rules = typeof rule === "string" ? [rule] : rule;
    const same = findings.find(
      (f) =>
        f.kind === kind &&
        f.detail === detail &&
        f.rules.join() === rules.join(),
    );
    if (same) {
      same.evidence.push(...evidence);
      return;
    }
    findings.push({
      rules,
      kind,
      detail,
      evidence: [...evidence],
      status: review ? "NEEDS_REVIEW" : "FAIL",
    });
  }
  const ib = e.ingredients_block;
  // Layer 4 did not collect a panel for the ingredient block. Keep the location, avoid guessing the side.
  const block: Evidence[] = ib.box_2d
    ? [
        {
          box_2d: ib.box_2d,
          panel: "UNKNOWN",
          region: "Ingredient block",
          text: ib.items_in_printed_order.join(", "),
        },
      ]
    : [];
  const visible = (k: Field) =>
    e[k].status === "PRESENT" && e[k].confidence !== "LOW";
  for (const k of keys) {
    const f = e[k],
      [rule, label] = declarations[k];
    if (f.status === "NOT_FOUND") {
      const verified = confirmed.includes(k);
      add(
        rule,
        (verified ? "MISSING_" : "CHECK_") + k.toUpperCase(),
        label +
          (verified
            ? " absent after visual check of both panels."
            : " not detected. Check both panels before confirming absence."),
        [],
        !verified,
      );
    } else if (!visible(k))
      add(
        rule,
        "UNCERTAIN_" + k.toUpperCase(),
        label + " is unreadable or low confidence.",
        "occurrences" in f ? f.occurrences : block,
        true,
      );
  }
  function each(
    k: Exclude<Field, "ingredients_block">,
    fn: (o: Evidence) => void,
  ) {
    if (visible(k)) e[k].occurrences.forEach(fn);
  }
  if (visible("product_name")) productLines(e).forEach((o) => {
    const a = norm(o.text),
      b = norm(p.product_name);
    if (a !== b) {
      const typo = near(a, b);
      add(
        typo ? ["1.1", "2.2"] : "1.1",
        typo ? "NAME_SPELLING" : "NAME_MISMATCH",
        o.text + " differs from " + p.product_name + ".",
        [o],
      );
    }
  });
  each("net_quantity", (o) => {
    const c = compareNetQuantity(o.text, p.net_quantity);
    if (c.status === "UNREADABLE")
      add(
        "1.2",
        "QUANTITY_FORMAT",
        "Verify number and unit in " + o.text + ".",
        [o],
        true,
      );
    if (c.status === "FAIL")
      add(
        "1.2",
        c.reason === "VALUE" ? "QUANTITY_MISMATCH" : "QUANTITY_UNIT",
        c.actual + " printed, expected " + c.expected + ".",
        [o],
      );
  });
  each("mrp", (o) => {
    const c = compareMrp(o.text, p.mrp_paise);
    if (c.status === "FAIL")
      add(
        "1.3",
        "MRP_MISMATCH",
        c.actual + " printed, expected " + c.expected + ".",
        [o],
      );
    else if (
      c.status === "UNREADABLE" ||
      (!verifiedPrefixes.includes("mrp") &&
       !/(?:\bMRP\s*[:.-]?\s*Rs\.?|₹)\s*\d/i.test(o.text))
    )
      add(
        "1.3",
        "MRP_FORMAT",
        "Verify MRP label, currency and amount in " + o.text + ".",
        [o],
        c.status === "UNREADABLE" || possible.includes("mrp"),
      );
  });
  const meta = await sharp(image).metadata();
  async function measure(o: Evidence) {
    const box = toPixelBox(o.box_2d, meta.width!, meta.height!);
    if (box.width * box.height > 1500000) return null;
    const g = await measureGlyphHeight(image, box, 2, 0.8);
    return g && g.glyphsUsed >= 3 ? g.heightPx : null;
  }
  // An empty MRP box cannot prove a tax placement error. Reuse the same pixel measurement for rule 2.1.
  const priceHeights: (number | null)[] = [];
  for (const o of e.mrp.occurrences.slice(0, 8))
    priceHeights.push(await measure(o));
  const priceLocated =
    priceHeights.length === e.mrp.occurrences.length &&
    priceHeights.every((n) => n !== null);
  each("tax_phrase", (o) => {
    if (!hasTaxPhrase(o.text))
      add(
        "1.4",
        "TAX_WORDING",
        "Expected Inclusive of all taxes. Read " + o.text + ".",
        [o],
      );
    else if (!visible("mrp") || !priceLocated) skip.add("1.4");
    else if (
      !e.mrp.occurrences.some(
        (m) =>
          m.panel === o.panel &&
          m.panel !== "UNKNOWN" &&
          isNextTo(toNormalisedBox(m.box_2d), toNormalisedBox(o.box_2d)),
      )
    )
      add(
        "1.4",
        "TAX_POSITION",
        "Check distance from the MRP on the same panel.",
        [o, ...e.mrp.occurrences],
        o.panel === "UNKNOWN" ||
          e.mrp.occurrences.some((m) => m.panel === "UNKNOWN"),
      );
  });
  each("batch_no", (o) => {
    if (!verifiedPrefixes.includes("batch_no") && !/\bbatch\s+no\b\.?\s*[:#-]?\s*[A-Z0-9]+/i.test(o.text))
      add(
        "1.5",
        "BATCH_LABEL",
        "Expected Batch No. followed by a value. Read " + o.text + ".",
        [o],
        possible.includes("batch_no"),
      );
  });
  each("manufacturing_date", (o) => {
    if (!monthYear(o.text))
      add(
        "1.6",
        "MFG_DATE",
        "Expected manufacturing month and year. Read " + o.text + ".",
        [o],
      );
  });
  each("expiry", (o) => {
    if ((!verifiedPrefixes.includes("expiry") && !/\b(?:use before|expiry)\b/i.test(o.text)) || !monthYear(o.text))
      add(
        "1.7",
        "EXPIRY_FORMAT",
        "Expected Use before or Expiry with month and year. Read " +
          o.text +
          ".",
        [o],
        possible.includes("expiry"),
      );
  });
  each("manufacturer_name_address", (o) => {
    const address = o.text.replace(
      /^.*?(?:manufactured by|manufacturer)\s*:?\s*/i,
      "",
    );
    if (!/\b[1-9]\d{5}\b/.test(address))
      add(
        "1.8",
        "MANUFACTURER_PIN",
        "Manufacturer address needs a six-digit PIN.",
        [o],
      );
    else if (
      (address.match(/[a-z]{2,}/gi) || []).length < 5 ||
      !/[,\n]/.test(address)
    )
      add(
        "1.8",
        "ADDRESS_COMPLETENESS",
        "Verify the manufacturer name and full address.",
        [o],
        true,
      );
  });
  each("manufacturing_licence", (o) => {
    if (!/\d/.test(o.text))
      add(
        "1.9",
        "LICENCE_NUMBER",
        "Verify the manufacturing licence identifier.",
        [o],
        true,
      );
  });
  each("customer_care", (o) => {
    if (
      !/[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(o.text) &&
      !/\b\d(?:[\s()+-]*\d){9,14}\b/.test(o.text)
    )
      add(
        "1.10",
        "CONTACT_INVALID",
        "No complete email address or phone detected.",
        [o],
      );
  });
  for (const k of ["directions_for_use", "cautions"] as const)
    each(k, (o) => {
      if (
        !norm(o.text)
          .replace(
            /^(directions( for use)?|cautions?|how to use|warnings?)\b/,
            "",
          )
          .trim()
      )
        add(
          "1.12",
          "EMPTY_" + k.toUpperCase(),
          declarations[k][1] + " heading has no instructions.",
          [o],
        );
    });
  if (visible("ingredients_block")) {
    for (const x of checkIngredients(
      p.ingredients_in_order,
      ib.items_in_printed_order,
    ).issues) {
      switch (x.type) {
        case "MISSING":
          add(
            "1.11",
            "MISSING_INGREDIENT",
            x.expected + " is missing from the printed list.",
            block,
          );
          break;
        case "EXTRA":
          add(
            "1.11",
            "EXTRA_INGREDIENT",
            x.observed + " is extra or duplicated.",
            block,
          );
          break;
        case "TYPO":
          add(
            ["2.2", "1.11"],
            "INGREDIENT_SPELLING",
            x.observed + " should read " + x.expected + ".",
            block,
          );
          break;
        case "OUT_OF_ORDER":
          add(
            "1.11",
            "INGREDIENT_ORDER",
            "Check the position of " + x.expected + " against the master list.",
            block,
          );
          break;
        case "AMBIGUOUS":
          add(
            "1.11",
            "INGREDIENT_MATCH",
            "Verify possible matches for " + x.expected + ".",
            block,
            true,
          );
      }
    }
  }
  if (!visible("ingredients_block") || !visible("product_name"))
    skip.add("2.2");
  if (!e.section_headings.length)
    add(
      "2.2",
      "CHECK_HEADINGS",
      "No section headings were transcribed. Check spelling manually.",
      [],
      true,
    );
  for (const o of e.section_headings) {
    const h = norm(o.text);
    if (headings.includes(h)) continue;
    const suggestions = headings.filter((s) => near(h, s));
    if (suggestions.length === 1)
      add(
        "2.2",
        "HEADING_SPELLING",
        o.text + " should read " + suggestions[0].toUpperCase() + ".",
        [o],
      );
    else
      add(
        "2.2",
        "CHECK_HEADING",
        "Check spelling of " + o.text + ".",
        [o],
        true,
      );
  }
  for (const o of e.claims) {
    const c = evaluateClaim(o.text, p.approved_claims);
    if (c.verdict === "FAIL")
      add(
        c.ruleCodes,
        c.rule32.length ? "MEDICAL_CLAIM" : "ABSOLUTE_CLAIM",
        "“" +
          o.text +
          "” contains " +
          [...c.rule32, ...c.rule33].join(", ") +
          ".",
        [o],
      );
    if (c.verdict === "NEEDS_SEMANTIC_CHECK")
      add(
        "3.1",
        "CLAIM_EQUIVALENCE",
        "Compare “" +
          o.text +
          "” with the approved wording for " +
          p.product_code +
          ".",
        [o],
        true,
      );
  }
  const reference =
    visible("ingredients_block") && block.length
      ? await measure(block[0])
      : null;
  const measurements: Report["measurements"] = { reference, targets: [] };
  for (const k of ["mrp", "net_quantity"] as const) {
    if (!e[k].occurrences.length || !visible("ingredients_block")) {
      skip.add("2.1");
      continue;
    }
    const targets = e[k].occurrences;
    const heights: (number | null)[] = k === "mrp" ? priceHeights : [];
    if (k !== "mrp")
      for (const o of targets.slice(0, 8)) heights.push(await measure(o));
    const valid = heights.filter((v): v is number => v !== null);
    const size =
      reference && valid.length
        ? decidePackageLegibility(valid, reference)
        : null;
    const status =
      !size || (size.status !== "PASS" && valid.length !== targets.length)
        ? "NEEDS_REVIEW"
        : size.status;
    measurements.targets.push({ field: k, heights, status });
    if (status !== "PASS")
      add(
        "2.1",
        k.toUpperCase() + (status === "FAIL" ? "_TOO_SMALL" : "_SIZE"),
        declarations[k][1] +
          (size
            ? " " + size.usedPx + " px vs ingredients " + reference + " px."
            : " size could not be measured reliably."),
        [...targets, ...block],
        status === "NEEDS_REVIEW",
      );
  }
  const checks: Report["checks"] = Object.entries(ruleNames).map(
    ([code, label]) => {
      const rows = findings.filter((f) => f.rules.includes(code));
      return {
        code,
        label,
        status: rows.some((f) => f.status === "FAIL")
          ? "FAIL"
          : rows.length
            ? "NEEDS_REVIEW"
            : skip.has(code)
              ? "SKIPPED"
              : "PASS",
      };
    },
  );
  return {
    product: p.product_code,
    confirmed,
    verifiedPrefixes: [...verifiedPrefixes],
    findings,
    checks,
    measurements,
    overall: findings.some((f) => f.status === "FAIL")
      ? "ISSUES_FOUND"
      : checks.some((c) => c.status !== "PASS")
        ? "NEEDS_REVIEW"
        : "NO_AUTOMATED_ISSUES",
  };
}
