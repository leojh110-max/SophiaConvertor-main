#!/usr/bin/env node
/**
 * One-off: set product_type_id for Earring category products (21–25) from
 * name, description, and seo_keywords. Unmatched products default to 21 (Drop Earring).
 */
const fs = require("fs");
const path = require("path");
const {
  buildCategoryById,
  buildCorpusFromSourceItem,
  enrichSeoKeywordsWithTaxonomy,
  sourceSeoKeywords,
} = require("./resolve_product_taxonomy.js");

const EARRING_CATEGORY_ID = "10000000-0000-0000-0000-000000000014";
const DEFAULT_PRODUCT_TYPE_ID = 21;

const CLASSIFICATION_RULES = [
  { productTypeId: 24, patterns: [/\bclip[\s-]?on\b/i, /\bclipon\b/i] },
  { productTypeId: 25, patterns: [/\bearring jacket\b/i, /\bjacket earring\b/i, /\bjacket\b/i] },
  { productTypeId: 23, patterns: [/\bchandelier\b/i] },
  { productTypeId: 22, patterns: [/\bhoops?\b/i, /\bhuggies?\b/i] },
  { productTypeId: 21, patterns: [/\bdrop\b/i, /\bdangl(?:e|ing)\b/i] },
];

const root = process.cwd();
const sourcePath = path.join(root, "source.json");
const categories = JSON.parse(fs.readFileSync(path.join(root, "target_json", "01_categories.json"), "utf8"));
const productTypesRaw = JSON.parse(fs.readFileSync(path.join(root, "target_json", "02_product_types.json"), "utf8"));
const productTypeById = new Map(productTypesRaw.map((p) => [p.product_type_id, p]));

function classifyEarringProductType(corpus) {
  for (const rule of CLASSIFICATION_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(corpus)) {
        return rule.productTypeId;
      }
    }
  }
  return DEFAULT_PRODUCT_TYPE_ID;
}

const data = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
if (!Array.isArray(data)) {
  throw new Error("source.json must be an array.");
}

const categoryById = buildCategoryById(categories);
const counts = new Map();
const samples = new Map();
let updated = 0;
let skipped = 0;

for (const product of data) {
  if (!product || typeof product !== "object") continue;
  if (product.category_id !== EARRING_CATEGORY_ID) continue;

  const corpus = buildCorpusFromSourceItem(product);
  const productTypeId = classifyEarringProductType(corpus);
  const previousTypeId = Number(product.product_type_id);

  if (previousTypeId !== productTypeId) {
    product.product_type_id = productTypeId;
    const pt = productTypeById.get(productTypeId) || null;
    product.seo_keywords = enrichSeoKeywordsWithTaxonomy(
      sourceSeoKeywords(product),
      EARRING_CATEGORY_ID,
      pt,
      categoryById,
    );
    updated += 1;
  } else {
    skipped += 1;
  }

  counts.set(productTypeId, (counts.get(productTypeId) || 0) + 1);
  if (!samples.has(productTypeId)) {
    samples.set(productTypeId, `${product.sku} — ${String(product.name || "").slice(0, 70)}`);
  }
}

console.log("Earring product_type_id migration");
console.log(`Category: ${EARRING_CATEGORY_ID}`);
console.log(`Products in category: ${[...counts.values()].reduce((a, b) => a + b, 0)}`);
console.log(`Updated: ${updated}; unchanged: ${skipped}`);
console.log("\nAssignment summary:");

for (const [typeId, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
  const label = productTypeById.get(typeId)?.label || "unknown";
  console.log(`  ${typeId} (${label}): ${count}`);
  console.log(`    sample: ${samples.get(typeId)}`);
}

const invalid = data.filter(
  (p) => p.category_id === EARRING_CATEGORY_ID && ![21, 22, 23, 24, 25].includes(Number(p.product_type_id)),
);
if (invalid.length > 0) {
  throw new Error(`${invalid.length} Earring products still have invalid product_type_id.`);
}

console.log("\nNote: products without explicit subtype keywords default to 21 (Drop Earring).");
console.log("Stud-like items are included in that default unless a more specific rule matches.");

fs.writeFileSync(sourcePath, `${JSON.stringify(data, null, 2)}\n`);
console.log(`\nWrote ${sourcePath}`);
