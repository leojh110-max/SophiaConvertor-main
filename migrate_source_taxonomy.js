#!/usr/bin/env node
/**
 * One-off: migrate source.json from root-level `category` string to
 * `category_id` + `product_type_id`, and enrich seo_keywords (category hierarchy + product type label).
 */
const fs = require("fs");
const path = require("path");
const {
  buildCategoryById,
  buildCorpusFromSourceItem,
  enrichSeoKeywordsWithTaxonomy,
  sourceSeoKeywords,
  isValidProductTypeId,
  isValidUuidCategory,
  resolveTaxonomyFromCorpus,
} = require("./resolve_product_taxonomy.js");

const root = process.cwd();
const sourcePath = path.join(root, "source.json");
const categories = JSON.parse(fs.readFileSync(path.join(root, "target_json", "01_categories.json"), "utf8"));
const productTypesRaw = JSON.parse(fs.readFileSync(path.join(root, "target_json", "02_product_types.json"), "utf8"));

const data = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
if (!Array.isArray(data)) {
  throw new Error("source.json must be an array.");
}

const categoryById = buildCategoryById(categories);
const productTypeIds = new Set(productTypesRaw.map((p) => p.product_type_id));
const productTypeById = new Map(productTypesRaw.map((p) => [p.product_type_id, p]));

let inferred = 0;
let kept = 0;

for (const product of data) {
  if (!product || typeof product !== "object") continue;

  const corpus = buildCorpusFromSourceItem(product);
  const resolved = resolveTaxonomyFromCorpus(corpus, categories, productTypesRaw);
  const categoryValid = isValidUuidCategory(product.category_id, categoryById);
  const ptRow = productTypeById.get(Number(product.product_type_id));
  const productTypeValid =
    isValidProductTypeId(product.product_type_id, productTypeIds)
    && ptRow
    && ptRow.category_id === product.category_id;

  let categoryId = resolved.category_id;
  let productTypeId = resolved.product_type_id;

  if (categoryValid && productTypeValid) {
    categoryId = product.category_id;
    productTypeId = Number(product.product_type_id);
    kept += 1;
  } else {
    inferred += 1;
  }

  const pt = productTypeById.get(productTypeId) || null;
  delete product.category;
  product.category_id = categoryId;
  product.product_type_id = productTypeId;
  product.seo_keywords = enrichSeoKeywordsWithTaxonomy(
    sourceSeoKeywords(product),
    categoryId,
    pt,
    categoryById,
  );
  delete product.tags;
}

console.log(`Kept existing taxonomy for ${kept} products; re-inferred ${inferred}`);

fs.writeFileSync(sourcePath, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Migrated ${data.length} products in ${sourcePath}`);
