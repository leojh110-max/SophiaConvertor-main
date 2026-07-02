"use strict";

const DEFAULT_CATEGORY_ID = "10000000-0000-0000-0000-000000000011";
const DEFAULT_PRODUCT_TYPE_ID = 5;

function asString(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function normalizeLegacyCategoryHint(value) {
  const text = asString(value).replace(/[-_]+/g, " ").trim();
  if (/bands?/i.test(text)) return "Wedding Band";
  if (/bracelets?/i.test(text)) return "Bracelet";
  if (/earrings?/i.test(text)) return "Earring";
  if (/pendants?/i.test(text)) return "Pendant";
  if (/necklaces?/i.test(text)) return "Pendant";
  if (/charms?/i.test(text)) return "Charm Bracelet";
  if (/rings?/i.test(text)) return "Solitaire Ring";
  return text || "Solitaire Ring";
}

function buildCategoryLookup(categories) {
  return new Map(categories.map((c) => [asString(c.name).toLowerCase(), c.id]));
}

function buildCategoryById(categories) {
  return new Map(categories.map((c) => [c.id, c]));
}

function buildProductTypeLookup(productTypes, categories) {
  const byCategoryId = new Map();
  const byCategoryIds = new Map();
  const byName = new Map();
  const categoryById = new Map((categories || []).map((c) => [c.id, c]));

  for (const productType of productTypes) {
    byCategoryId.set(productType.category_id, productType.product_type_id);
    if (!byCategoryIds.has(productType.category_id)) {
      byCategoryIds.set(productType.category_id, []);
    }
    byCategoryIds.get(productType.category_id).push(productType.product_type_id);
    byName.set(asString(productType.type_name).toLowerCase(), productType.product_type_id);
    byName.set(asString(productType.description).toLowerCase(), productType.product_type_id);
    byName.set(asString(productType.label).toLowerCase(), productType.product_type_id);
  }
  for (const ids of byCategoryIds.values()) {
    ids.sort((a, b) => a - b);
  }

  return { byCategoryId, byCategoryIds, byName, categoryById };
}

function resolveProductTypeIdWithHint(categoryId, productTypes, nameHintLower) {
  const fromCategory = () => {
    const list = productTypes.byCategoryIds.get(categoryId);
    return list && list.length ? list[0] : undefined;
  };
  return (
    (nameHintLower ? productTypes.byName.get(nameHintLower) : undefined)
    || productTypes.byCategoryId.get(categoryId)
    || fromCategory()
    || DEFAULT_PRODUCT_TYPE_ID
  );
}

function buildCorpusFromStrings(parts) {
  return parts
    .flat()
    .filter((p) => p !== null && p !== undefined)
    .map((p) => asString(p).toLowerCase())
    .filter(Boolean)
    .join(" \n ");
}

function buildCorpusFromSophiaProduct(product) {
  const parts = [
    product.name,
    product.slug,
    product.short_description,
    product.description,
  ];
  if (Array.isArray(product.categories)) {
    for (const c of product.categories) {
      if (c && c.name) parts.push(c.name);
      if (c && c.slug) parts.push(String(c.slug).replace(/-/g, " "));
    }
  }
  if (Array.isArray(product.tags)) {
    for (const t of product.tags) {
      if (t && t.name) parts.push(t.name);
      if (t && t.slug) parts.push(String(t.slug).replace(/-/g, " "));
    }
  }
  return buildCorpusFromStrings(parts);
}

function sourceSeoKeywords(product) {
  if (Array.isArray(product?.seo_keywords)) return product.seo_keywords;
  if (Array.isArray(product?.tags)) return product.tags;
  return [];
}

function buildCorpusFromSourceItem(product) {
  const parts = [product.name, product.description];
  parts.push(...sourceSeoKeywords(product));
  if (product.slug) parts.push(product.slug);
  if (product.short_description) parts.push(product.short_description);
  return buildCorpusFromStrings(parts);
}

function scoreProductTypeMatch(pt, categoryById, corpus) {
  const cat = categoryById.get(pt.category_id);
  const needles = [];
  needles.push(asString(pt.label).toLowerCase());
  needles.push(asString(pt.description).toLowerCase());
  needles.push(asString(pt.type_name).replace(/_/g, " ").toLowerCase());
  if (cat) {
    needles.push(asString(cat.name).toLowerCase());
    let p = cat.parent_category_id;
    while (p) {
      const pc = categoryById.get(p);
      if (!pc) break;
      needles.push(asString(pc.name).toLowerCase());
      p = pc.parent_category_id;
    }
  }
  let score = 0;
  for (const n of needles) {
    if (n.length < 2) continue;
    if (corpus.includes(n)) score += n.length * 2;
  }
  return score;
}

function resolveTaxonomyFromCorpus(corpus, categories, productTypesRaw) {
  const categoryById = buildCategoryById(categories);
  const productTypes = buildProductTypeLookup(productTypesRaw, categories);
  const categoriesByName = buildCategoryLookup(categories);

  let bestPt = null;
  let bestScore = -1;
  for (const pt of productTypesRaw) {
    const s = scoreProductTypeMatch(pt, categoryById, corpus);
    if (s > bestScore) {
      bestScore = s;
      bestPt = pt;
    } else if (s === bestScore && s > 0 && bestPt && pt.product_type_id < bestPt.product_type_id) {
      bestPt = pt;
    }
  }

  if (bestPt && bestScore > 0) {
    return {
      category_id: bestPt.category_id,
      product_type_id: bestPt.product_type_id,
      productType: bestPt,
    };
  }

  const synthetic = normalizeLegacyCategoryHint(corpus);
  const categoryId = categoriesByName.get(synthetic.toLowerCase()) || DEFAULT_CATEGORY_ID;
  const productTypeId = resolveProductTypeIdWithHint(
    categoryId,
    productTypes,
    synthetic.toLowerCase(),
  );
  const ptRow = productTypesRaw.find((p) => p.product_type_id === productTypeId) || null;
  return {
    category_id: categoryId,
    product_type_id: productTypeId,
    productType: ptRow,
  };
}

function categoryHierarchyNamesTopDown(categoryId, categoryById) {
  const chain = [];
  let id = categoryId;
  while (id) {
    const c = categoryById.get(id);
    if (!c) break;
    chain.push(c.name);
    id = c.parent_category_id;
  }
  return chain.reverse();
}

function uniqueStrings(items) {
  const seen = new Set();
  const out = [];
  for (const item of items || []) {
    const text = asString(item);
    const key = text.toLowerCase();
    if (text && !seen.has(key)) {
      seen.add(key);
      out.push(text);
    }
  }
  return out;
}

function enrichSeoKeywordsWithTaxonomy(seoKeywords, categoryId, productType, categoryById) {
  const base = Array.isArray(seoKeywords) ? [...seoKeywords] : [];
  const hierarchy = categoryHierarchyNamesTopDown(categoryId, categoryById);
  const label = productType && productType.label ? asString(productType.label) : "";
  return uniqueStrings([...base, ...hierarchy, label]);
}

function isValidUuidCategory(id, categoryById) {
  return typeof id === "string" && categoryById.has(id);
}

function isValidProductTypeId(id, productTypeIds) {
  return Number.isFinite(Number(id)) && productTypeIds.has(Number(id));
}

function resolveCategoryIdFromProductFull(product, categories, productTypesRaw) {
  const categoryById = buildCategoryById(categories);
  const categoriesByName = buildCategoryLookup(categories);
  const cid = product && product.category_id;
  if (isValidUuidCategory(cid, categoryById)) {
    return cid;
  }
  if (product && product.category !== undefined && product.category !== null && asString(product.category)) {
    const synthetic = normalizeLegacyCategoryHint(product.category);
    return categoriesByName.get(synthetic.toLowerCase()) || DEFAULT_CATEGORY_ID;
  }
  const corpus = buildCorpusFromSourceItem(product);
  return resolveTaxonomyFromCorpus(corpus, categories, productTypesRaw).category_id;
}

function resolveProductTypeIdFromProductFull(product, categoryId, productTypes, productTypesRaw, categories) {
  const ids = new Set(productTypesRaw.map((p) => p.product_type_id));
  const pid = product && product.product_type_id;
  if (isValidProductTypeId(pid, ids)) {
    return Number(pid);
  }
  const corpus = buildCorpusFromSourceItem(product);
  const inferred = resolveTaxonomyFromCorpus(corpus, categories, productTypesRaw);
  if (inferred.category_id === categoryId) {
    return inferred.product_type_id;
  }
  const hint =
    product && product.category !== undefined && product.category !== null && asString(product.category)
      ? normalizeLegacyCategoryHint(product.category).toLowerCase()
      : normalizeLegacyCategoryHint(corpus).toLowerCase();
  return resolveProductTypeIdWithHint(categoryId, productTypes, hint);
}

module.exports = {
  DEFAULT_CATEGORY_ID,
  DEFAULT_PRODUCT_TYPE_ID,
  asString,
  normalizeLegacyCategoryHint,
  buildCategoryLookup,
  buildCategoryById,
  buildProductTypeLookup,
  buildCorpusFromSophiaProduct,
  buildCorpusFromSourceItem,
  sourceSeoKeywords,
  isValidUuidCategory,
  isValidProductTypeId,
  resolveTaxonomyFromCorpus,
  categoryHierarchyNamesTopDown,
  uniqueStrings,
  enrichSeoKeywordsWithTaxonomy,
  resolveProductTypeIdWithHint,
  resolveCategoryIdFromProductFull,
  resolveProductTypeIdFromProductFull,
};
