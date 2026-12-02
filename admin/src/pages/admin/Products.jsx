import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../lib/AuthContext";
import { Search, ArrowUpDown, ImagePlus, Trash2 } from "lucide-react";
import { api, productImageUrl, errorMessage } from "../../lib/api";
import BackButton from "../../Components/admin/BackButton";
import { SkeletonBlock, SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import { JEWELLERY_CATEGORY_ICONS } from "../../Components/admin/categoryIconMap";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import "./Products.css";

const CATEGORY_ICONS = {
  Rings: "💍",
  Necklaces: "📿",
  Bracelets: "✨",
  Earrings: "💎",
  Pendants: "🔸",
  Anklets: "🔗",
  Chains: "⛓️",
  "Bridal Jewellery": "👜",
};

const DEFAULT_ICON = "💎";

import {
  getCategoryType,
  isRentalCategoryName,
  PRODUCT_CATEGORY_NAMES,
} from "../../lib/categoryTypes";

const BRIDAL_CATEGORY = "Bridal Jewellery";
const DISPLAY_RENTAL_CATEGORY = "Bridal Sets";

const DEFAULT_RENTAL_CATEGORIES = [
  "Bridal Sets",
];

function isRentalCategory(name) {
  return isRentalCategoryName(name);
}

function getType(category, backendCategories = []) {
  return getCategoryType(category, backendCategories);
}

function findBackendCategory(displayName, backendCategories = [], targetType = null) {
  if (!displayName) return null;
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/s$/, "");
  const targetNorm = norm(displayName);
  const cleanTargetType = targetType ? String(targetType).trim().toLowerCase() : null;

  // Filter backend categories by targetType if specified
  const filtered = cleanTargetType
    ? backendCategories.filter((c) => {
        const cType = String(c.type || "").trim().toLowerCase();
        return cleanTargetType === "rental"
          ? cType === "rental" || isRentalCategoryName(c.name)
          : cType === "product" || (!cType && !isRentalCategoryName(c.name));
      })
    : backendCategories;

  // Exact match within filtered
  const exact = filtered.find(
    (c) => c.name.toLowerCase() === displayName.toLowerCase()
  );
  if (exact) return exact;

  // Singular/plural normalized match within filtered
  const normalized = filtered.find(
    (c) => norm(c.name) === targetNorm
  );
  if (normalized) return normalized;

  // Special rental set mapping: Bridal Sets / Bridal Set -> Bridal Jewellery / Rentals
  if (targetNorm === "bridal set" && cleanTargetType !== "product") {
    const bridal = backendCategories.find(
      (c) =>
        c.name.toLowerCase() === "bridal jewellery" ||
        c.name.toLowerCase() === "bridal sets" ||
        c.name.toLowerCase() === "bridal set" ||
        c.name.toLowerCase() === "rentals"
    );
    if (bridal) return bridal;
  }

  // Fallback to any matching category if targetType filter found nothing
  return (
    backendCategories.find(
      (c) => c.name.toLowerCase() === displayName.toLowerCase() || norm(c.name) === targetNorm
    ) || null
  );
}

const SORT_COLUMNS = [
  { key: "name", label: "Product" },
  { key: "price", label: "Price" },
  { key: "material", label: "Material" },
  { key: "weight", label: "Weight" },
  { key: "size", label: "Size" },
  { key: "stock", label: "Stock" },
  { key: "status", label: "Status" },
];

function parsePrice(price) {
  return Number(String(price).replace(/[^0-9.]/g, "")) || 0;
}

function parseWeight(weight) {
  return Number(String(weight).replace(/[^0-9.]/g, "")) || 0;
}

/*
 * True if the text contains a negative number,
 * e.g. "-5g" or "Medium / -18 inch".
 * A hyphen inside a range such as "18-20 inch" is still allowed.
 */
function hasNegativeNumber(value) {
  return /(^|[\s(/])-\s*\d/.test(String(value ?? ""));
}

/*
 * True if the text contains at least one number greater than zero,
 * e.g. "5g" or "2.5 g". "0g" and "gold" return false.
 */
function hasPositiveNumber(value) {
  const numbers = String(value ?? "").match(/\d+(\.\d+)?/g);
  return Boolean(numbers) && numbers.some((n) => Number(n) > 0);
}

/*
 * Size must be a measurement ("18", "18 inch", "16-18 inches", 18")
 * or a standard size word ("Small", "Medium", "Large", "Adjustable"...).
 * Random text like "fghj" or "mary" is rejected.
 * Words and measurements can be combined: "Medium / 18 inch".
 */
const SIZE_WORDS = new Set([
  "xs", "s", "m", "l", "xl", "xxl", "xxxl",
  "small", "medium", "large", "extra",
  "adjustable", "free", "one", "size", "standard", "regular",
  "in", "inch", "inches", "cm", "mm", "to", "and",
]);

function isValidSize(value) {
  const tokens = String(value ?? "")
    .toLowerCase()
    .replace(/[\/,()&+\-–]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return false;

  return tokens.every((token) => {
    if (SIZE_WORDS.has(token)) return true;

    const measurement = token.match(/^(\d+(?:\.\d+)?)(?:"|in|inch|inches|cm|mm)?$/);
    return Boolean(measurement) && Number(measurement[1]) > 0;
  });
}

/*
 * Backend:
 *     Bridal Jewellery
 *
 * Admin display:
 *     Rentals
 *
 * The backend value is never changed.
 */
function getDisplayCategory(categoryName) {
  if (
    categoryName === BRIDAL_CATEGORY ||
    categoryName === "Bridal Set" ||
    categoryName === "Rentals"
  ) {
    return DISPLAY_RENTAL_CATEGORY;
  }
  return categoryName;
}

/*
 * The Inventory page treats stock === 0 as "Out of Stock", but changing stock
 * there never updates the saved status field. So the status shown (and filtered)
 * here is worked out from the stock too, to keep both pages in agreement.
 */
function getDisplayStatus(product) {
  const isZeroStock =
    product.stock != null && Number(product.stock) === 0;

  return isZeroStock || product.status === "Out of Stock"
    ? "Out of Stock"
    : product.status;
}

function toDisplayProduct(product, categoriesList = []) {
  const rawImages = Array.isArray(product.images) && product.images.length > 0
    ? product.images
    : product.image ? [product.image] : [];
  const imageUrls = rawImages
    .map((image) => typeof image === "string" ? image : productImageUrl(image))
    .filter(Boolean);

  const categoryObj = typeof product.category === "object" ? product.category : null;
  const categoryId = categoryObj?._id
    ? String(categoryObj._id)
    : (typeof product.category === "string" ? product.category : null);
  const categoryName = categoryObj?.name || (typeof product.category === "string" ? product.category : "Uncategorized");

  // Lookup category document in loaded categories to check exact type
  const matchedCat = categoriesList.find((c) => String(c._id) === String(categoryId)) || categoryObj;
  const catType = String(matchedCat?.type || "").trim().toLowerCase();

  const isKnownRentalName =
    /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i.test(categoryName) ||
    /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i.test(matchedCat?.name || "");

  // Determine isRental:
  // 1. Explicit product.isRental === true -> true
  // 2. Explicit product.isRental === false -> false
  // 3. Category explicitly marked 'rental' -> true
  // 4. Category explicitly marked 'product' -> false (even if a rental category with same name exists!)
  // 5. Category name is known bridal/party rental collection -> true
  // 6. Default -> false
  let isRental = false;
  if (product.isRental === true || product.isRental === "true") {
    isRental = true;
  } else if (product.isRental === false || product.isRental === "false") {
    isRental = false;
  } else if (catType === "rental") {
    isRental = true;
  } else if (catType === "product") {
    isRental = false;
  } else if (isKnownRentalName) {
    isRental = true;
  } else {
    isRental = false;
  }

  return {
    id: product._id,
    name: product.name,
    category: getDisplayCategory(categoryName),
    backendCategory: categoryName,
    categoryId,
    categoryType: isRental ? "rental" : "product",
    isRental,
    description: product.description || "",
    price: `₹${Number(product.price).toLocaleString("en-IN")}`,
    material: product.material || "",
    weight: product.weight || "",
    size: product.size || "",
    stock: product.stock,
    status: product.status,
    displayStatus: getDisplayStatus(product),
    available: product.available,
    image: imageUrls[0] || null,
    imageGallery: imageUrls,
  };
}

const emptyForm = {
  name: "",
  category: "",
  description: "",
  price: "",
  material: "",
  weight: "",
  size: "",
  stock: "",
  status: "Active",
  existingImageUrls: [],
  imageFiles: [],
  newFilePreviews: [],
};

function Products() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [categoryTab, setCategoryTab] = useState("products");
  const [formCategoryType, setFormCategoryType] = useState("Product");

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const productCategoriesList = useMemo(() => {
    const list = [...PRODUCT_CATEGORY_NAMES].filter((name) => !isRentalCategory(name));
    categories.forEach((cat) => {
      const isRental = cat.type === "rental" || getType(cat, categories) === "Rental";
      if (!isRental && cat.status !== "Inactive") {
        const norm = (s) => String(s || "").trim().toLowerCase().replace(/s$/, "");
        const existingIdx = list.findIndex((item) => norm(item) === norm(cat.name));
        if (existingIdx !== -1) {
          list[existingIdx] = cat.name;
        } else {
          list.push(cat.name);
        }
      }
    });
    return list;
  }, [categories]);

  const rentalCategoriesList = useMemo(() => {
    const list = [...DEFAULT_RENTAL_CATEGORIES];
    categories.forEach((cat) => {
      const isRental = cat.type === "rental" || getType(cat, categories) === "Rental" || isRentalCategory(cat?.name);
      if (isRental && cat.status !== "Inactive") {
        const displayName = getDisplayCategory(cat.name);
        if (!list.some((item) => item.toLowerCase() === displayName.toLowerCase())) {
          list.push(displayName);
        }
      }
    });
    return list;
  }, [categories]);

  const formAvailableCategories = useMemo(() => {
    const list = [];
    const seen = new Set();

    categories.forEach((cat) => {
      if (cat.status === "Inactive") return;
      const lower = String(cat?.name || "").trim().toLowerCase();
      if (lower === "rentals" || lower === "rental") return;

      const catType = getType(cat, categories);
      if (formCategoryType === "Rental") {
        if (catType === "Rental") {
          const displayName = getDisplayCategory(cat.name);
          if (!seen.has(displayName.toLowerCase())) {
            seen.add(displayName.toLowerCase());
            list.push({ ...cat, name: displayName });
          }
        }
      } else {
        if (catType === "Product" && !isRentalCategory(cat.name)) {
          if (!seen.has(cat.name.toLowerCase())) {
            seen.add(cat.name.toLowerCase());
            list.push(cat);
          }
        }
      }
    });

    if (formCategoryType === "Rental" && !seen.has("bridal sets")) {
      const bridalBackend = findBackendCategory("Bridal Sets", categories);
      list.push({
        _id: bridalBackend?._id || "rental-bridal-sets",
        name: "Bridal Sets",
        type: "rental",
      });
    }

    return list;
  }, [categories, formCategoryType]);

  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState("asc");

  const [formData, setFormData] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [deletingProduct, setDeletingProduct] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  /*
   * Browser history support.
   *
   * Categories
   *    ↓
   * Selected category
   *    ↓
   * Add/Edit product
   *
   * Browser back and our BackButton therefore behave consistently.
   */
  useEffect(() => {
    const currentState = window.history.state;

    if (currentState?.adminProductsView !== "root") {
      window.history.replaceState(
        {
          ...currentState,
          adminProductsView: "root",
          categoryTab: currentState?.categoryTab || "products",
        },
        "",
        window.location.href
      );
    }

    const handleHistoryChange = (event) => {
      const view = event.state?.adminProductsView;

      setShowForm(view === "form");
      setEditingProduct(null);

      setSelectedCategory(
        view === "category" || view === "form"
          ? event.state.category
          : null
      );
      if (event.state?.categoryTab) {
        setCategoryTab(event.state.categoryTab);
      }
    };

    window.addEventListener("popstate", handleHistoryChange);

    return () => {
      window.removeEventListener(
        "popstate",
        handleHistoryChange
      );
    };
  }, []);

  /*
   * Load products and categories from backend.
   */
  const loadData = async () => {
    setLoading(true);
    setError("");

    try {
      const [productsData, categoriesData, rentalCatsData] = await Promise.all([
        api.get("/products?type=all"),
        api.get("/categories?type=all"),
        api.get("/rentals/categories").catch(() => []),
      ]);

      const catMap = new Map();
      (categoriesData || []).forEach((c) => {
        const isPartyWear = String(c.name || "").trim().toLowerCase() === "party wear";
        catMap.set(c._id, isPartyWear ? { ...c, type: "rental" } : c);
      });
      (rentalCatsData || []).forEach((c) => catMap.set(c._id, { ...c, type: "rental" }));

      const allCategories = Array.from(catMap.values());
      setCategories(allCategories);
      setProducts(productsData.map((p) => toDisplayProduct(p, allCategories)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadData, 0);

    return () => clearTimeout(timer);
  }, []);

  /*
   * Open Add Product form.
   */
  const handleAddProduct = () => {
    window.history.pushState(
      {
        ...window.history.state,
        adminProductsView: "form",
        category: selectedCategory,
        categoryTab,
      },
      "",
      window.location.href
    );

    setEditingProduct(null);
    setFormError("");
    setFieldErrors({});

    const isRental =
      categoryTab === "rentals" ||
      (selectedCategory && getType(selectedCategory, categories) === "Rental");
    setFormCategoryType(isRental ? "Rental" : "Product");

    const backendCat = findBackendCategory(selectedCategory, categories, isRental ? "rental" : "product");
    setFormData({
      ...emptyForm,
      category: backendCat ? backendCat.name : (selectedCategory || ""),
    });

    setShowForm(true);
  };

  /*
   * Open Edit Product form.
   */
  const handleEditProduct = (product) => {
    window.history.pushState(
      {
        ...window.history.state,
        adminProductsView: "form",
        category: selectedCategory,
        categoryTab,
      },
      "",
      window.location.href
    );

    setEditingProduct(product);
    setFormError("");
    setFieldErrors({});

    const prodCat = product.backendCategory || product.category;
    const isRental = product.isRental !== undefined ? product.isRental : (categoryTab === "rentals" || getType(prodCat, categories) === "Rental");
    setFormCategoryType(isRental ? "Rental" : "Product");

    setFormData({
      name: product.name,
      category: product.backendCategory,
      description: product.description || "",
      price: String(parsePrice(product.price)),
      material: product.material,
      weight: product.weight,
      size: product.size,
      stock: product.stock,
      status: product.status,
      existingImageUrls: Array.isArray(product.imageGallery)
        ? product.imageGallery
        : product.image ? [product.image] : [],
      imageFiles: [],
      newFilePreviews: [],
    });

    setShowForm(true);
  };

  /*
   * Open a category.
   */
  const openCategory = (category) => {
    window.history.pushState(
      {
        ...window.history.state,
        adminProductsView: "category",
        category,
        categoryTab,
      },
      "",
      window.location.href
    );

    setSelectedCategory(category);
  };

  /*
   * Close current nested view.
   */
  const closeNestedView = () => {
    const currentView =
      window.history.state?.adminProductsView;

    if (
      currentView === "category" ||
      currentView === "form"
    ) {
      window.history.back();
      return;
    }

    setShowForm(false);
    setSelectedCategory(null);
  };

  /*
   * Form field changes.
   */
  const handleChange = (event) => {
    let { name, value } = event.target;

    // Weight and size can never start with a minus sign.
    if (
      (name === "weight" || name === "size") &&
      value.trimStart().startsWith("-")
    ) {
      value = value.trimStart().replace(/^-+\s*/, "");
    }

    setFormData({
      ...formData,
      [name]: value,
    });

    setFieldErrors((current) =>
      current[name] ? { ...current, [name]: undefined } : current
    );
  };

  /*
   * Product image selection.
   */
  const handleImageChange = (event) => {
    const picked = Array.from(event.target.files);
    if (!picked.length) return;

    setFormData((prev) => {
      const remainingSlots = Math.max(0, 6 - prev.imageFiles.length);
      const toAdd = picked.slice(0, remainingSlots);
      if (!toAdd.length) return prev;

      return {
        ...prev,
        imageFiles: [...prev.imageFiles, ...toAdd],
        newFilePreviews: [
          ...prev.newFilePreviews,
          ...toAdd.map((file) => URL.createObjectURL(file)),
        ],
      };
    });

    event.target.value = "";
  };

  const handleRemoveImage = (index) => {
    setFormData((prev) => ({
      ...prev,
      imageFiles: prev.imageFiles.filter((_, fileIndex) => fileIndex !== index),
      newFilePreviews: prev.newFilePreviews.filter((_, previewIndex) => previewIndex !== index),
    }));
  };

  /*
   * Add / Update product.
   */
  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");

    const productName = String(formData.name ?? "").trim();
    const description = String(formData.description ?? "").trim();
    const material = String(formData.material ?? "").trim();
    const weight = String(formData.weight ?? "").trim();
    const size = String(formData.size ?? "").trim();
    const priceText = String(formData.price ?? "").trim();
    const stockText = String(formData.stock ?? "").trim();
    const price = Number(priceText);
    const stock = Number(stockText);

    const isRentalTarget = formCategoryType === "Rental";
    const category =
      categories.find(
        (cat) =>
          cat.name.toLowerCase() === formData.category.toLowerCase() &&
          (isRentalTarget ? cat.type === "rental" : cat.type !== "rental")
      ) ||
      findBackendCategory(formData.category, categories, isRentalTarget ? "rental" : "product");

    const errors = {};

    if (!productName) {
      errors.name = "Enter a product name.";
    }

    if (!category) {
      errors.category = "Please select a category.";
    }

    if (!description) {
      errors.description = "Enter a product description.";
    }

    if (!priceText) {
      errors.price = "Enter the product price.";
    } else if (!Number.isFinite(price) || price < 0) {
      errors.price = "Price must be a valid, non-negative number.";
    }

    if (!material) {
      errors.material = "Enter the product material, e.g. Gold.";
    }

    if (!weight) {
      errors.weight = "Enter the product weight, e.g. 5g.";
    } else if (hasNegativeNumber(weight)) {
      errors.weight = "Weight cannot be negative.";
    } else if (!hasPositiveNumber(weight)) {
      errors.weight = "Enter a valid weight greater than 0, e.g. 5g.";
    }

    if (!size) {
      errors.size = "Enter the product size, e.g. Medium or 18 inch.";
    } else if (hasNegativeNumber(size)) {
      errors.size = "Size cannot be negative.";
    } else if (!isValidSize(size)) {
      errors.size =
        "Enter a valid size, e.g. 18 inch, 16-18 inches, Small, Medium, Large or Adjustable.";
    }

    if (!stockText) {
      errors.stock = "Enter the stock quantity.";
    } else if (
      !Number.isFinite(stock) ||
      stock < 0 ||
      !Number.isInteger(stock)
    ) {
      errors.stock = "Stock must be a whole number, 0 or more.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);

      // Jump to the first field with a problem (in on-screen order).
      const firstInvalid = [
        "name",
        "category",
        "description",
        "price",
        "material",
        "weight",
        "size",
        "stock",
      ].find((key) => errors[key]);

      document
        .querySelector(`.product-form-card [name="${firstInvalid}"]`)
        ?.focus();

      return;
    }

    setFieldErrors({});

    setSaving(true);

    try {
      const body = new FormData();

      const isRentalItem =
        formCategoryType === "Rental" ||
        category.type === "rental" ||
        getType(category, categories) === "Rental" ||
        isRentalCategory(category.name);

      body.append("name", productName);
      body.append("isRental", String(isRentalItem));
      body.append(
        "description",
        description
      );
      body.append("category", category._id);
      body.append(
        "price",
        String(price)
      );
      body.append(
        "material",
        material
      );
      body.append(
        "weight",
        weight
      );
      body.append(
        "size",
        size
      );
      body.append(
        "stock",
        String(stock)
      );
      body.append(
        "status",
        formData.status
      );

      formData.imageFiles.forEach((file) => body.append("images", file));

      if (editingProduct) {
        await api.putForm(
          `/products/${editingProduct.id}`,
          body
        );
      } else {
        await api.postForm(
          "/products",
          body
        );
      }

      closeNestedView();

      await loadData();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /*
   * Delete product.
   *
   * Clicking Delete opens a confirmation modal;
   * the product is only removed once it is confirmed.
   */
  const handleDeleteProduct = (product) => {
    setDeleteError("");
    setDeletingProduct(product);
  };

  const confirmDeleteProduct = async () => {
    if (!deletingProduct) return;

    setDeleting(true);
    setDeleteError("");

    try {
      await api.delete(
        `/products/${deletingProduct.id}`
      );

      setProducts((current) =>
        current.filter(
          (item) => item.id !== deletingProduct.id
        )
      );

      setDeletingProduct(null);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  /*
   * Check if a product belongs to a given category in the active tab (rental vs purchase).
   */
  const isProductMatch = (product, categoryName, isRentalTab) => {
    const isProductRental = Boolean(product.isRental);
    if (isRentalTab !== isProductRental) {
      return false;
    }

    const normCatName = String(categoryName || "").trim().toLowerCase();
    const prodCatNorm = String(product.category || "").trim().toLowerCase();
    const prodBackendCatNorm = String(product.backendCategory || "").trim().toLowerCase();

    // Bridal Sets alias mapping: matches Bridal Sets, Bridal Jewellery, Bridal Set, Rentals
    if (normCatName === "bridal sets" || normCatName === "bridal set") {
      return (
        prodCatNorm === "bridal sets" ||
        prodCatNorm === "bridal set" ||
        prodBackendCatNorm === "bridal sets" ||
        prodBackendCatNorm === "bridal set" ||
        prodBackendCatNorm === "bridal jewellery" ||
        prodBackendCatNorm === "rentals" ||
        prodBackendCatNorm === "rental"
      );
    }

    // Direct match by category or backendCategory
    if (prodCatNorm === normCatName || prodBackendCatNorm === normCatName) {
      return true;
    }

    // Match by backend category ID
    const targetType = isRentalTab ? "rental" : "product";
    const backendCat = findBackendCategory(categoryName, categories, targetType);
    if (backendCat?._id && product.categoryId && String(product.categoryId) === String(backendCat._id)) {
      return true;
    }

    // Singular / plural normalization
    const stripS = (s) => s.replace(/s$/, "");
    if (stripS(prodCatNorm) === stripS(normCatName) || stripS(prodBackendCatNorm) === stripS(normCatName)) {
      return true;
    }

    return false;
  };

  /*
   * Product count for any category name (matching singular/plural or rental set mapping).
   */
  const getProductCount = (categoryName, isRentalTab = categoryTab === "rentals") => {
    return products.filter((product) => isProductMatch(product, categoryName, isRentalTab)).length;
  };

  /*
   * Products belonging to selected category.
   */
  const categoryProducts = useMemo(() => {
    const isRentalTab = categoryTab === "rentals";

    if (selectedCategory) {
      return products.filter((product) => isProductMatch(product, selectedCategory, isRentalTab));
    }

    return isRentalTab
      ? products.filter((p) => p.isRental)
      : products.filter((p) => !p.isRental);
  }, [products, selectedCategory, categoryTab, categories]);

  /*
   * Search + status filter.
   */
  const filteredProducts =
    categoryProducts.filter(
      (product) => {
        const query =
          searchTerm.trim().toLowerCase();

        const matchesSearch =
          product.name
            .toLowerCase()
            .includes(query) ||
          product.material
            .toLowerCase()
            .includes(query);

        const matchesStatus =
          statusFilter === "All" ||
          product.displayStatus === statusFilter;

        return (
          matchesSearch &&
          matchesStatus
        );
      }
    );

  /*
   * Sorting.
   */
  const sortedProducts = useMemo(() => {
    return [...filteredProducts].sort(
      (a, b) => {
        let valueA;
        let valueB;

        if (sortKey === "price") {
          valueA = parsePrice(a.price);
          valueB = parsePrice(b.price);
        } else if (sortKey === "weight") {
          valueA = parseWeight(a.weight);
          valueB = parseWeight(b.weight);
        } else if (sortKey === "stock") {
          valueA = a.stock;
          valueB = b.stock;
        } else if (sortKey === "status") {
          valueA = a.displayStatus.toLowerCase();
          valueB = b.displayStatus.toLowerCase();
        } else {
          valueA = String(
            a[sortKey]
          ).toLowerCase();

          valueB = String(
            b[sortKey]
          ).toLowerCase();
        }

        if (valueA < valueB) {
          return sortDir === "asc"
            ? -1
            : 1;
        }

        if (valueA > valueB) {
          return sortDir === "asc"
            ? 1
            : -1;
        }

        return 0;
      }
    );
  }, [
    filteredProducts,
    sortKey,
    sortDir,
  ]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(
        sortDir === "asc"
          ? "desc"
          : "asc"
      );
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const fieldError = (key) =>
    fieldErrors[key] ? (
      <span className="field-error" role="alert">
        {fieldErrors[key]}
      </span>
    ) : null;

  return (
    <div className="products-page">

      {/* =====================================================
          HEADER
      ====================================================== */}

      <div className="products-header">

        <div>
          <h1>
            {selectedCategory
              ? selectedCategory
              : isStaff ? "Products" : "Product Management"}
          </h1>

          <p>
            {selectedCategory
              ? `Browsing ${selectedCategory.toLowerCase()} in your catalog.`
              : isStaff
                ? "Browse products and product details."
                : "Manage your jewelry products, inventory and product details."}
          </p>
        </div>

        {!isStaff && (
          <button
            className="add-product-btn"
            onClick={handleAddProduct}
            disabled={categories.length === 0}
          >
            + Add Product
          </button>
        )}

      </div>

      {/* =====================================================
          ERRORS
      ====================================================== */}

      {error && (
        <p
          className="admin-error-banner"
          role="alert"
        >
          {error}
        </p>
      )}

      {!isStaff && !loading &&
        categories.length === 0 && (
          <p className="admin-error-banner">
            No categories yet — create one
            under Categories before adding
            products.
          </p>
        )}

      {/* =====================================================
          CATEGORY GRID
      ====================================================== */}

      {!showForm &&
        !selectedCategory && (
          <div className="category-section">

            {/* Tab Navigation */}
            <div className="category-tabs" role="tablist" aria-label="Category Types">
              <button
                type="button"
                role="tab"
                aria-selected={categoryTab === "products"}
                className={`category-tab${categoryTab === "products" ? " active" : ""}`}
                onClick={() => {
                  setCategoryTab("products");
                  setSelectedCategory(null);
                }}
              >
                Product Categories
                <span className="category-tab-badge">
                  {productCategoriesList.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={categoryTab === "rentals"}
                className={`category-tab${categoryTab === "rentals" ? " active" : ""}`}
                onClick={() => {
                  setCategoryTab("rentals");
                  setSelectedCategory(null);
                }}
              >
                Rental Categories
                <span className="category-tab-badge">
                  {rentalCategoriesList.length}
                </span>
              </button>
            </div>

            {categoryTab === "products" ? (
              <div className="category-grid">
                {loading &&
                  Array.from({ length: 6 }, (_, index) => (
                    <div className="category-card" key={index} aria-hidden="true">
                      <SkeletonBlock style={{ width: 46, height: 46, borderRadius: "50%" }} />
                      <div className="category-card-content">
                        <SkeletonBlock style={{ width: 105, marginBottom: 8 }} />
                        <SkeletonBlock style={{ width: 68, height: 10 }} />
                      </div>
                      <SkeletonBlock style={{ width: 10, height: 16 }} />
                    </div>
                  ))}

                {!loading &&
                  productCategoriesList.map((catName) => {
                    const CategoryIcon =
                      JEWELLERY_CATEGORY_ICONS[catName] ||
                      JEWELLERY_CATEGORY_ICONS[findBackendCategory(catName, categories, "product")?.name];
                    const count = getProductCount(catName, false);

                    return (
                      <button
                        key={catName}
                        type="button"
                        className="category-card"
                        onClick={() => openCategory(catName)}
                      >
                        <div className="category-icon-wrapper">
                          {CategoryIcon ? (
                            <CategoryIcon className="category-icon-svg" />
                          ) : (
                            <span className="category-icon-fallback">
                              ✦
                            </span>
                          )}
                        </div>

                        <div className="category-card-content">
                          <h3>{catName}</h3>

                          <span>
                            {count}{" "}
                            {count === 1 ? "product" : "products"}
                          </span>
                        </div>

                        <div
                          className="category-arrow"
                          aria-hidden="true"
                        >
                          →
                        </div>
                      </button>
                    );
                  })}
              </div>
            ) : (
              <div className="rental-categories-container">
                {loading && (
                  <div className="category-grid">
                    {Array.from({ length: 2 }, (_, index) => (
                      <div className="category-card" key={index} aria-hidden="true">
                        <SkeletonBlock style={{ width: 46, height: 46, borderRadius: "50%" }} />
                        <div className="category-card-content">
                          <SkeletonBlock style={{ width: 105, marginBottom: 8 }} />
                          <SkeletonBlock style={{ width: 68, height: 10 }} />
                        </div>
                        <SkeletonBlock style={{ width: 10, height: 16 }} />
                      </div>
                    ))}
                  </div>
                )}

                {!loading && (
                  <div className="category-grid">
                    {rentalCategoriesList.map((catName) => {
                      const CategoryIcon =
                        JEWELLERY_CATEGORY_ICONS[catName] ||
                        JEWELLERY_CATEGORY_ICONS[findBackendCategory(catName, categories, "rental")?.name];
                      const count = getProductCount(catName, true);

                      return (
                        <button
                          key={catName}
                          type="button"
                          className="category-card"
                          onClick={() => openCategory(catName)}
                        >
                          <div className="category-icon-wrapper">
                            {CategoryIcon ? (
                              <CategoryIcon className="category-icon-svg" />
                            ) : (
                              <span className="category-icon-fallback">
                                ✦
                              </span>
                            )}
                          </div>

                          <div className="category-card-content">
                            <h3>{catName}</h3>

                            <span>
                              {count}{" "}
                              {count === 1 ? "product" : "products"}
                            </span>
                          </div>

                          <div
                            className="category-arrow"
                            aria-hidden="true"
                          >
                            →
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      {/* =====================================================
          PRODUCT TABLE
      ====================================================== */}

      {!showForm &&
        selectedCategory && (
          <div className="products-card">

            <div className="table-header">

              <div className="table-header-title">

                <BackButton
                  onClick={
                    closeNestedView
                  }
                >
                </BackButton>

                <h2>
                  {selectedCategory}
                </h2>

              </div>

              <span>
                {sortedProducts.length}{" "}
                {sortedProducts.length === 1
                  ? "Product"
                  : "Products"}
              </span>

            </div>

            {/* Toolbar */}

            <div className="products-toolbar">

              <div className="product-search">
                <Search size={15} />

                <input
                  type="text"
                  placeholder="Search by name or material"
                  value={searchTerm}
                  onChange={(event) =>
                    setSearchTerm(
                      event.target.value
                    )
                  }
                />
              </div>

              <AdminFilterDropdown
                className="product-filter"
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: "All", label: "All Status" },
                  { value: "Active", label: "Active" },
                  { value: "Inactive", label: "Inactive" },
                  { value: "Out of Stock", label: "Out of Stock" },
                ]}
              />

            </div>

            <div className="table-container">

              <table className={isStaff ? "staff-products-table" : undefined}>

                <thead>
                  <tr>

                    {SORT_COLUMNS.map(
                      (col) => (
                        <th
                          key={col.key}
                          className={`sortable-th col-${col.key}`}
                          onClick={() =>
                            handleSort(
                              col.key
                            )
                          }
                        >
                          {col.label}

                          <ArrowUpDown
                            size={11}
                            className={
                              sortKey ===
                              col.key
                                ? "sort-active"
                                : ""
                            }
                          />
                        </th>
                      )
                    )}

                    {!isStaff && <th className="col-actions">Actions</th>}

                  </tr>
                </thead>

                <tbody aria-busy={loading}>

                  {loading && <SkeletonTableRows columns={isStaff ? 7 : 8} rows={6} widths={isStaff ? ["78%", "48%", "55%", "38%", "36%", "28%", "44%"] : ["78%", "48%", "55%", "38%", "36%", "28%", "44%", "58%"]} />}

                  {!loading && sortedProducts.length ===
                    0 && (
                    <tr>
                      <td
                        colSpan={isStaff ? "7" : "8"}
                        className="empty-row"
                      >
                        No products match
                        here.
                      </td>
                    </tr>
                  )}

                  {!loading && sortedProducts.map(
                    (product) => (
                      <tr
                        key={product.id}
                      >

                        <td className="col-name">
                          <div className="product-name">

                            <div className="product-image">

                              {product.image ? (
                                <img
                                  src={
                                    product.image
                                  }
                                  alt={
                                    product.name
                                  }
                                />
                              ) : (
                                CATEGORY_ICONS[
                                  product
                                    .backendCategory
                                ] ||
                                DEFAULT_ICON
                              )}

                            </div>

                            <strong title={product.name}>
                              {product.name}
                            </strong>

                          </div>
                        </td>

                        <td className="col-price">
                          <span className="product-price-val">{product.price}</span>
                        </td>

                        <td className="col-material">
                          {product.material}
                        </td>

                        <td className="col-weight">
                          {product.weight}
                        </td>

                        <td className="col-size">
                          {product.size}
                        </td>

                        <td className="col-stock">
                          <span
                            className={
                              product.stock <=
                              3
                                ? "stock-low"
                                : "stock-normal"
                            }
                          >
                            {product.stock}
                          </span>
                        </td>

                        <td className="col-status">
                          <span
                            className={`product-status ${product.displayStatus
                              .toLowerCase()
                              .replaceAll(
                                " ",
                                "-"
                              )}`}
                          >
                            {product.displayStatus}
                          </span>
                        </td>

                        {!isStaff && <td className="col-actions">
                          <div className="action-buttons">

                            <button
                              className="edit-btn"
                              onClick={() =>
                                handleEditProduct(
                                  product
                                )
                              }
                            >
                              Edit
                            </button>

                            <button
                              className="delete-btn"
                              onClick={() =>
                                handleDeleteProduct(
                                  product
                                )
                              }
                            >
                              Delete
                            </button>

                          </div>
                        </td>}

                      </tr>
                    )
                  )}

                </tbody>

              </table>

            </div>
          </div>
        )}

      {/* =====================================================
          ADD / EDIT PRODUCT FORM
      ====================================================== */}

      {!isStaff && showForm && (
        <div className="product-form-card">

          <div className="form-header">

            <div>

              <BackButton
                onClick={
                  closeNestedView
                }
              ></BackButton>

              <h2>
                {editingProduct
                  ? "Edit Product"
                  : "Add Product"}
              </h2>

            </div>

            <button
              type="button"
              className="close-btn"
              onClick={
                closeNestedView
              }
              aria-label="Close"
            >
              ✕
            </button>

          </div>

          {formError && (
            <p
              className="admin-error-banner"
              role="alert"
            >
              {formError}
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate>

            <div className="form-grid">

              {/* Product Name */}

              <div className="form-group">
                <label>
                  Product Name
                </label>

                <input
                  type="text"
                  name="name"
                  value={
                    formData.name
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="Enter product name"
                  required
                  aria-invalid={Boolean(fieldErrors.name)}
                />

                {fieldError("name")}
              </div>

              {/* Category Type */}
              <div className="form-group">
                <label>Category Type</label>
                <div
                  className="product-category-type-toggle"
                  role="radiogroup"
                  aria-label="Category type"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={formCategoryType === "Product"}
                    className={`product-type-option${formCategoryType === "Product" ? " active" : ""}`}
                    onClick={() => {
                      if (formCategoryType !== "Product") {
                        setFormCategoryType("Product");
                        setFormData((prev) => ({ ...prev, category: "" }));
                        setFieldErrors((prev) => ({ ...prev, category: "" }));
                      }
                    }}
                  >
                    Product Category
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={formCategoryType === "Rental"}
                    className={`product-type-option${formCategoryType === "Rental" ? " active" : ""}`}
                    onClick={() => {
                      if (formCategoryType !== "Rental") {
                        setFormCategoryType("Rental");
                        setFormData((prev) => ({ ...prev, category: "" }));
                        setFieldErrors((prev) => ({ ...prev, category: "" }));
                      }
                    }}
                  >
                    Rental Category
                  </button>
                </div>
              </div>

              {/* Category */}
              <div className="form-group">
                <label>Category</label>

                <select
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  required
                  aria-invalid={Boolean(fieldErrors.category)}
                >
                  <option value="">
                    {formCategoryType === "Rental"
                      ? "Select rental category"
                      : "Select product category"}
                  </option>

                  {formAvailableCategories.map((cat) => (
                    <option key={cat._id} value={cat.name}>
                      {getDisplayCategory(cat.name)}
                    </option>
                  ))}
                </select>

                {fieldError("category")}
              </div>

              {/* Description */}

              <div className="form-group full-width">

                <label>
                  Description
                </label>

                <textarea
                  name="description"
                  value={
                    formData.description
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="Enter product description"
                  rows="4"
                  required
                  aria-invalid={Boolean(fieldErrors.description)}
                />

                {fieldError("description")}

              </div>

              {/* Product Images */}

              <div className="form-group full-width">

                <label>
                  Product Images
                  <span className="optional-label"> (up to 6)</span>
                </label>

                <div className="image-upload">

                  {(formData.existingImageUrls.length > 0 || formData.newFilePreviews.length > 0) ? (
                    <div className="image-thumbnails">
                      {(formData.newFilePreviews.length > 0
                        ? formData.newFilePreviews
                        : formData.existingImageUrls
                      ).map((src, index) => {
                        const isReplacement = formData.newFilePreviews.length > 0;
                        return (
                          <div
                            key={`${isReplacement ? "new" : "saved"}-${index}`}
                            className="image-thumb-wrap"
                          >
                            <img
                              src={src}
                              alt={`${isReplacement ? "New" : "Saved"} image ${index + 1}`}
                              className="image-thumb"
                            />
                            {isReplacement && (
                              <button
                                type="button"
                                className="image-thumb-remove"
                                onClick={() => handleRemoveImage(index)}
                                aria-label={`Remove replacement image ${index + 1}`}
                              >
                                ✕
                              </button>
                            )}
                            <span className="image-thumb-badge">
                              {index === 0 ? "Main" : isReplacement ? "New" : "Saved"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="image-placeholder">
                      <ImagePlus size={22} />
                      <span>No images selected</span>
                    </div>
                  )}

                  {formData.newFilePreviews.length > 0 && (
                    <p className="image-replace-note">
                      Saving will replace all saved images with this selection.
                    </p>
                  )}

                  {formData.imageFiles.length < 6 && (
                    <label className="image-upload-btn">
                      {formData.imageFiles.length === 0
                        ? editingProduct ? "Replace Images" : "Choose Images"
                        : "Add More"}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleImageChange}
                        style={{ display: "none" }}
                      />
                    </label>
                  )}

                </div>

              </div>

              {/* Price */}

              <div className="form-group">

                <label>
                  Price
                </label>

                <input
                  type="number"
                  name="price"
                  value={
                    formData.price
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="Enter price"
                  min="0"
                  step="any"
                  required
                  aria-invalid={Boolean(fieldErrors.price)}
                />

                {fieldError("price")}

              </div>

              {/* Material */}

              <div className="form-group">

                <label>
                  Material
                </label>

                <input
                  type="text"
                  name="material"
                  value={
                    formData.material
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="e.g. Gold"
                  required
                  aria-invalid={Boolean(fieldErrors.material)}
                />

                {fieldError("material")}

              </div>

              {/* Weight */}

              <div className="form-group">

                <label>
                  Weight
                </label>

                <input
                  type="text"
                  name="weight"
                  value={
                    formData.weight
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="e.g. 5g"
                  required
                  aria-invalid={Boolean(fieldErrors.weight)}
                />

                {fieldError("weight")}

              </div>

              {/* Size */}

              <div className="form-group">

                <label>
                  Size
                </label>

                <input
                  type="text"
                  name="size"
                  value={
                    formData.size
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="e.g. Medium / 18 inch"
                  required
                  aria-invalid={Boolean(fieldErrors.size)}
                />

                {fieldError("size")}

              </div>

              {/* Stock */}

              <div className="form-group">

                <label>
                  Stock Quantity
                </label>

                <input
                  type="number"
                  name="stock"
                  value={
                    formData.stock
                  }
                  onChange={
                    handleChange
                  }
                  placeholder="Enter stock quantity"
                  min="0"
                  step="1"
                  required
                  aria-invalid={Boolean(fieldErrors.stock)}
                />

                {fieldError("stock")}

              </div>

              {/* Status */}

              <div className="form-group">

                <label>
                  Product Status
                </label>

                <select
                  name="status"
                  value={
                    formData.status
                  }
                  onChange={
                    handleChange
                  }
                >
                  <option value="Active">
                    Active
                  </option>

                  <option value="Inactive">
                    Inactive
                  </option>

                  <option value="Out of Stock">
                    Out of Stock
                  </option>
                </select>

              </div>

            </div>

            {/* Form Buttons */}

            <div className="form-actions">

              <button
                type="button"
                className="cancel-btn"
                onClick={
                  closeNestedView
                }
              >
                Cancel
              </button>

              <button
                type="submit"
                className="save-btn"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : editingProduct
                  ? "Update Product"
                  : "Add Product"}
              </button>

            </div>

          </form>

        </div>
      )}

      {/* =====================================================
          DELETE PRODUCT CONFIRMATION
      ====================================================== */}

      {deletingProduct && (
        <div
          className="product-delete-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setDeletingProduct(null);
            }
          }}
        >
          <section
            className="product-delete-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="product-delete-title"
            aria-describedby="product-delete-description"
          >
            <div className="product-delete-icon">
              <Trash2 size={20} />
            </div>

            <h2 id="product-delete-title">Delete product?</h2>

            <p id="product-delete-description">
              You are about to permanently delete this product. This action
              cannot be undone.
            </p>

            <div className="product-delete-details">
              <span>Product</span>
              <strong>{deletingProduct.name}</strong>
            </div>

            {deleteError && (
              <p className="product-delete-error" role="alert">
                {deleteError}
              </p>
            )}

            <div className="product-delete-actions">
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                disabled={deleting}
              >
                Cancel
              </button>

              <button
                type="button"
                className="confirm"
                onClick={confirmDeleteProduct}
                disabled={deleting}
              >
                {deleting ? "Deleting…" : "Delete product"}
              </button>
            </div>
          </section>
        </div>
      )}

    </div>
  );
}

export default Products;
