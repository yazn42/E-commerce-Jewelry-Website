const CATEGORY_TYPES_KEY = "jw_category_types";

export const PRODUCT_CATEGORY_NAMES = [
  "Anklet",
  "Chain",
  "Bangles",
  "Bracelet",
  "Earrings",
  "Necklace",
  "Rings",
];

const STANDARD_PRODUCT_NORMS = new Set([
  "anklet",
  "chain",
  "bangle",
  "bracelet",
  "earring",
  "necklace",
  "ring",
]);

const KNOWN_RENTAL_NAMES = new Set([
  "bridal sets",
  "bridal set",
  "bridal jewellery",
  "rentals",
  "rental",
  "party wear",
  "party wears",
]);

export function getStoredCategoryTypes() {
  try {
    const raw = localStorage.getItem(CATEGORY_TYPES_KEY);
    const types = raw ? JSON.parse(raw) : {};
    // Purge corrupted standard product keys (like 'chains') if stored by name
    let modified = false;
    for (const prodNorm of STANDARD_PRODUCT_NORMS) {
      if (types[prodNorm] === "rental") {
        delete types[prodNorm];
        modified = true;
      }
      if (types[prodNorm + "s"] === "rental") {
        delete types[prodNorm + "s"];
        modified = true;
      }
    }
    if (modified) {
      localStorage.setItem(CATEGORY_TYPES_KEY, JSON.stringify(types));
    }
    return types;
  } catch {
    return {};
  }
}

export function saveCategoryType(id, name, type) {
  try {
    const types = getStoredCategoryTypes();
    const cleanType = String(type || "").toLowerCase().trim();
    if (id) types[String(id)] = cleanType;
    if (name) {
      const norm = String(name).toLowerCase().trim();
      const singular = norm.replace(/s$/, "");
      // Only key by name if it's not a standard product name that could collide
      if (!STANDARD_PRODUCT_NORMS.has(singular)) {
        types[norm] = cleanType;
      }
    }
    localStorage.setItem(CATEGORY_TYPES_KEY, JSON.stringify(types));
  } catch {
    // ignore
  }
}

export function isRentalCategoryName(name) {
  const norm = String(name || "").trim().toLowerCase();
  if (KNOWN_RENTAL_NAMES.has(norm)) return true;

  // Standard product categories (Chains, Rings, Necklaces, etc.) cannot be rental by name alone
  const singular = norm.replace(/s$/, "");
  if (STANDARD_PRODUCT_NORMS.has(singular)) return false;

  const storedTypes = getStoredCategoryTypes();
  if (storedTypes[norm] === "rental") return true;
  if (storedTypes[norm] === "product") return false;

  return true;
}

export function getCategoryType(category, backendCategories = []) {
  if (!category) return "Product";

  const getNormName = (c) => {
    if (!c) return "";
    if (typeof c === "object") return String(c.name || "").toLowerCase().trim();
    return String(c).toLowerCase().trim();
  };

  const name = getNormName(category);
  const catId = typeof category === "object" && category?._id ? String(category._id) : null;
  const singular = name.replace(/s$/, "");

  // 1. Explicit type on category object takes highest precedence (from DB)
  if (typeof category === "object" && category?.type) {
    const typeStr = String(category.type).toLowerCase().trim();
    if (typeStr === "rental") return "Rental";
    if (typeStr === "product") return "Product";
  }

  // 2. Known rental names take precedence
  if (KNOWN_RENTAL_NAMES.has(name)) {
    return "Rental";
  }

  // 3. If queried by string name without an _id and it's a standard product category name, it is Product!
  if (!catId && STANDARD_PRODUCT_NORMS.has(singular)) {
    return "Product";
  }

  // 4. Check matching backend categories if available
  if (Array.isArray(backendCategories) && backendCategories.length > 0) {
    const found = backendCategories.find(
      (c) => (catId && String(c._id) === catId) || (!catId && c.name && c.name.toLowerCase().trim() === name)
    );
    if (found?.type) {
      const typeStr = String(found.type).toLowerCase().trim();
      if (typeStr === "rental") return "Rental";
      if (typeStr === "product") return "Product";
    }
    if (found && KNOWN_RENTAL_NAMES.has(String(found.name || "").toLowerCase().trim())) {
      return "Rental";
    }
  }

  // 5. Check localStorage mappings
  const storedTypes = getStoredCategoryTypes();
  if (catId && storedTypes[catId]) {
    const st = storedTypes[catId];
    if (st === "rental") return "Rental";
    if (st === "product") return "Product";
  }
  if (name && !STANDARD_PRODUCT_NORMS.has(singular) && storedTypes[name]) {
    const st = storedTypes[name];
    if (st === "rental") return "Rental";
    if (st === "product") return "Product";
  }

  // 6. If it's one of the standard product categories (e.g. Rings, Necklaces, etc.), return Product
  if (STANDARD_PRODUCT_NORMS.has(singular)) {
    return "Product";
  }

  // 7. Any other category not in standard products defaults to Rental
  return "Rental";
}
