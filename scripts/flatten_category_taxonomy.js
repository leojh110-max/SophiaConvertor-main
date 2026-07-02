#!/usr/bin/env node
/**
 * Flatten categories to two levels (top + child).
 * Remap product type category_id from removed third-level categories to child-level parents.
 * Validate product_type_attributes still cover all product types.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const categoriesPath = path.join(root, "target_json", "01_categories.json");
const productTypesPath = path.join(root, "target_json", "02_product_types.json");
const attributesPath = path.join(root, "target_json", "03_product_type_attributes.json");

function isThirdLevel(category, categoryById) {
  if (!category.parent_category_id) return false;
  const parent = categoryById.get(category.parent_category_id);
  return Boolean(parent && parent.parent_category_id);
}

function main() {
  const categories = JSON.parse(fs.readFileSync(categoriesPath, "utf8"));
  const productTypes = JSON.parse(fs.readFileSync(productTypesPath, "utf8"));
  const attributes = JSON.parse(fs.readFileSync(attributesPath, "utf8"));

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const removedToChild = new Map();

  for (const category of categories) {
    if (!isThirdLevel(category, categoryById)) continue;
    removedToChild.set(category.id, category.parent_category_id);
  }

  const flatCategories = categories.filter((c) => !removedToChild.has(c.id));

  for (const productType of productTypes) {
    const mapped = removedToChild.get(productType.category_id);
    if (mapped) {
      productType.category_id = mapped;
    }
  }

  const ptIds = new Set(productTypes.map((p) => p.product_type_id));
  const attrPtIds = new Set(attributes.map((a) => a.product_type_id));
  const missing = [...ptIds].filter((id) => !attrPtIds.has(id));
  if (missing.length) {
    throw new Error(`Missing attributes for product_type_id: ${missing.join(", ")}`);
  }

  const invalidCategoryRefs = productTypes.filter(
    (p) => !flatCategories.some((c) => c.id === p.category_id),
  );
  if (invalidCategoryRefs.length) {
    throw new Error(
      `Product types reference unknown categories: ${invalidCategoryRefs
        .map((p) => `${p.type_name} -> ${p.category_id}`)
        .join("; ")}`,
    );
  }

  const thirdRemaining = flatCategories.filter((c) => isThirdLevel(c, new Map(flatCategories.map((x) => [x.id, x]))));
  if (thirdRemaining.length) {
    throw new Error(`Categories still have third level: ${thirdRemaining.map((c) => c.name).join(", ")}`);
  }

  fs.writeFileSync(categoriesPath, `${JSON.stringify(flatCategories, null, 2)}\n`);
  fs.writeFileSync(productTypesPath, `${JSON.stringify(productTypes, null, 2)}\n`);
  // Attributes keyed by product_type_id only; rewrite to normalize trailing newline after validation.
  fs.writeFileSync(attributesPath, `${JSON.stringify(attributes, null, 2)}\n`);

  console.log(`Removed ${removedToChild.size} third-level categories`);
  console.log(`Categories: ${categories.length} -> ${flatCategories.length}`);
  const remappedCount = productTypes.filter((p) =>
    [...removedToChild.keys()].some((oldId) => {
      const cat = categories.find((c) => c.id === oldId);
      return cat && removedToChild.get(oldId) === p.category_id;
    }),
  ).length;
  console.log(`Remapped ${remappedCount} product type category_id values`);
  console.log(`Product types: ${productTypes.length}, attributes rows: ${attributes.length}`);
}

main();
