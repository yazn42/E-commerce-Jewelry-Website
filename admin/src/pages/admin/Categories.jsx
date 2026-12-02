import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Pencil, Power, Trash2, Plus, X } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import { api, errorMessage } from "../../lib/api";
import { SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import "./Categories.css";

import { getCategoryType, saveCategoryType } from "../../lib/categoryTypes";
import { JEWELLERY_CATEGORY_ICONS } from "../../Components/admin/categoryIconMap";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";

const CATEGORY_TYPES = ["Product", "Rental"];
const emptyForm = { name: "", description: "", type: "" };

const getType = (category, backendCategories = []) => getCategoryType(category, backendCategories);
const getCategoryIcon = (name) => {
  const normalizedName = String(name || "").trim().toLowerCase();
  const iconEntry = Object.entries(JEWELLERY_CATEGORY_ICONS).find(
    ([categoryName]) => categoryName.toLowerCase() === normalizedName
  );
  return iconEntry?.[1] || null;
};

function CategoryNameIcon({ name }) {
  const Icon = getCategoryIcon(name);
  return Icon ? (
    <span className="category-table-icon" aria-hidden="true">
      <Icon />
    </span>
  ) : null;
}

function Categories() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [deletingCategory, setDeletingCategory] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [allCategories, rentalCategories] = await Promise.all([
        api.get("/categories?type=all"),
        api.get("/rentals/categories").catch(() => []),
      ]);
      const map = new Map();
      (allCategories || []).forEach((cat) => {
        const isPartyWear = String(cat.name || "").trim().toLowerCase() === "party wear";
        const cleanType = isPartyWear ? "rental" : (cat.type || "product");
        map.set(cat._id, { ...cat, type: cleanType });
      });
      (rentalCategories || []).forEach((cat) => map.set(cat._id, { ...cat, type: "rental" }));
      setCategories(Array.from(map.values()));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => loadCategories(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCategories]);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const closeForm = () => {
    resetForm();
    setFormError("");
    setFieldErrors({});
    setShowForm(false);
  };

  const handleCreateCategory = () => {
    if (showForm && !editingId) {
      closeForm();
    } else {
      resetForm();
      setFormError("");
      setFieldErrors({});
      if (typeFilter === "Rental") {
        setForm((prev) => ({ ...prev, type: "Rental" }));
      } else if (typeFilter === "Product") {
        setForm((prev) => ({ ...prev, type: "Product" }));
      }
      setShowForm(true);
    }
  };

  const editCategory = (category) => {
    setFormError("");
    setFieldErrors({});
    setEditingId(category._id);
    setForm({
      name: category.name || "",
      description: category.description || "",
      type: getType(category, categories),
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (event) => {
    event.preventDefault();
    setFormError("");
    const name = form.name.trim();
    const description = form.description.trim();
    const nextFieldErrors = {
      type: CATEGORY_TYPES.includes(form.type) ? "" : "Please select Product or Rental.",
      name: name ? "" : "Category name is required.",
      description: description ? "" : "Category description is required.",
    };
    setFieldErrors(nextFieldErrors);
    if (Object.values(nextFieldErrors).some(Boolean)) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const selectedType = form.type?.toLowerCase() === "rental" ? "rental" : "product";
      const payload = {
        name,
        description,
        type: selectedType,
      };
      let result;
      if (editingId) {
        result = await api.put(`/categories/${editingId}`, payload);
      } else {
        result = await api.post("/categories", payload);
      }
      const categoryId = result?._id || editingId;
      saveCategoryType(categoryId, name, selectedType);

      closeForm();
      await loadCategories();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFormChange = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({
      ...current,
      [field]:
        field === "type"
          ? ""
          : value.trim()
            ? ""
            : `${field === "name" ? "Category name" : "Category description"} is required.`,
    }));
    setFormError("");
  };

  const toggleStatus = async (category) => {
    const status = category.status === "Active" ? "Inactive" : "Active";
    setError("");
    try {
      const result = await api.patch(`/categories/${category._id}/status`, { status });
      setCategories((current) =>
        current.map((item) => (item._id === category._id ? result.category : item))
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const deleteCategory = (category) => {
    setDeleteError("");
    setDeletingCategory(category);
  };

  const confirmDeleteCategory = async () => {
    if (!deletingCategory) return;
    setDeleting(true);
    setDeleteError("");
    setError("");
    try {
      try {
        await api.delete(`/categories/${deletingCategory._id}`);
      } catch (delErr) {
        const isRentals =
          String(deletingCategory.name || "").trim().toLowerCase() === "rentals" ||
          String(deletingCategory.name || "").trim().toLowerCase() === "rental";

        let targetCategory = categories.find(
          (c) =>
            c._id !== deletingCategory._id &&
            (c.name.toLowerCase() === "bridal sets" || c.name.toLowerCase() === "bridal set")
        );

        if (!targetCategory) {
          const rentalCats = await api.get("/rentals/categories").catch(() => []);
          targetCategory = (rentalCats || []).find(
            (c) =>
              c._id !== deletingCategory._id &&
              (c.name.toLowerCase() === "bridal sets" || c.name.toLowerCase() === "bridal set")
          );
        }

        if (targetCategory && isRentals) {
          const prods = await api.get("/products");
          const prodsToMove = (prods || []).filter(
            (p) =>
              (p.category?._id || p.category) === deletingCategory._id ||
              (typeof p.category === "string" && p.category === deletingCategory.name)
          );

          for (const prod of prodsToMove) {
            await api.put(`/products/${prod._id}`, { category: targetCategory._id });
          }

          await api.delete(`/categories/${deletingCategory._id}`);
        } else {
          throw delErr;
        }
      }

      setCategories((current) => current.filter((item) => item._id !== deletingCategory._id));
      if (editingId === deletingCategory._id) closeForm();
      setDeletingCategory(null);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const productCount = useMemo(
    () => categories.filter((c) => getType(c, categories) === "Product").length,
    [categories]
  );
  const rentalCount = useMemo(
    () => categories.filter((c) => getType(c, categories) === "Rental").length,
    [categories]
  );

  const visibleCategories = useMemo(() => {
    const queryWords = search.toLowerCase().match(/[a-z0-9]+/g) || [];
    return categories.filter((category) => {
      const matchesStatus = statusFilter === "All" || category.status === statusFilter;
      const catType = getType(category, categories);
      const matchesType =
        typeFilter === "All"
          ? true
          : typeFilter === "Product"
            ? catType === "Product"
            : catType === "Rental";

      const searchableWords =
        `${category.name} ${category.description || ""}`.toLowerCase().match(/[a-z0-9]+/g) || [];
      const matchesQuery = queryWords.every((queryWord) =>
        searchableWords.some((word) => word.startsWith(queryWord))
      );
      return matchesStatus && matchesType && matchesQuery;
    });
  }, [categories, search, statusFilter, typeFilter]);

  return (
    <section className="categories-page">
      <header className="categories-header">
        <div>
          <h1>Categories</h1>
          <p>Create and maintain the categories used by the product catalogue.</p>
        </div>
        {!isStaff && (
          <button
            type="button"
            className="create-category-btn"
            onClick={handleCreateCategory}
          >
            + Create Category
          </button>
        )}
      </header>

      {error && <p className="categories-error" role="alert">{error}</p>}

      {/* Add / Edit Category Form */}
      {showForm && (
        <div className="categories-card category-form-card">
          <div className="form-card-header">
            <div>
              <h2>{editingId ? "Edit Category" : "Add New Category"}</h2>
              <p>
                {editingId
                  ? "Update the name or description for this category."
                  : "Create a new category for your product catalogue."}
              </p>
            </div>
            <button
              type="button"
              className="close-btn"
              onClick={closeForm}
              aria-label="Close form"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>

          <form className="category-form" onSubmit={submit}>
            <div className="form-field type-field" role="radiogroup" aria-label="Category type">
              <span>Category Type</span>
              <div className="type-options">
                {CATEGORY_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={form.type === type}
                    className={`type-option${form.type === type ? " selected" : ""}`}
                    onClick={() => handleFormChange("type", type)}
                  >
                    {type} Category
                  </button>
                ))}
              </div>
              {fieldErrors.type && <small className="category-field-error" role="alert">{fieldErrors.type}</small>}
            </div>

            <label className="form-field name-field">
              <span>Category Name</span>
              <input
                value={form.name}
                placeholder="e.g. Necklaces"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? "category-name-error" : undefined}
                onChange={(event) => handleFormChange("name", event.target.value)}
                onBlur={(event) => {
                  if (!event.target.value.trim()) setFieldErrors((current) => ({ ...current, name: "Category name is required." }));
                }}
              />
              {fieldErrors.name && <small className="category-field-error" id="category-name-error" role="alert">{fieldErrors.name}</small>}
            </label>

            <label className="form-field description-field">
              <span>Category Description</span>
              <input
                type="text"
                value={form.description}
                placeholder="A short description of this category"
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? "category-description-error" : undefined}
                onChange={(event) => handleFormChange("description", event.target.value)}
                onBlur={(event) => {
                  if (!event.target.value.trim()) setFieldErrors((current) => ({ ...current, description: "Category description is required." }));
                }}
              />
              {fieldErrors.description && <small className="category-field-error" id="category-description-error" role="alert">{fieldErrors.description}</small>}
            </label>

            {formError && <p className="category-form-error" role="alert">{formError}</p>}

            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={closeForm}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {!editingId && <Plus size={15} strokeWidth={2} />}
                {saving ? "Saving…" : editingId ? "Save Category" : "Add Category"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Category Classification Tabs */}
      <div className="category-type-tabs" role="tablist" aria-label="Category classification">
        <button
          type="button"
          role="tab"
          aria-selected={typeFilter === "All"}
          className={`category-type-tab${typeFilter === "All" ? " active" : ""}`}
          onClick={() => setTypeFilter("All")}
        >
          <span>All Categories</span>
          <span className="tab-count">{categories.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={typeFilter === "Product"}
          className={`category-type-tab${typeFilter === "Product" ? " active" : ""}`}
          onClick={() => setTypeFilter("Product")}
        >
          <span>Product Categories</span>
          <span className="tab-count">{productCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={typeFilter === "Rental"}
          className={`category-type-tab${typeFilter === "Rental" ? " active" : ""}`}
          onClick={() => setTypeFilter("Rental")}
        >
          <span>Rental Categories</span>
          <span className="tab-count">{rentalCount}</span>
        </button>
      </div>

      {/* Available Categories */}
      <div className="categories-card categories-table-card">
        <div className="card-header">
          <div>
            <h2>
              {typeFilter === "All"
                ? "Available Categories"
                : typeFilter === "Product"
                ? "Product Categories"
                : "Rental Categories"}
            </h2>
            <p>
              {visibleCategories.length} {visibleCategories.length === 1 ? "category" : "categories"} shown
            </p>
          </div>

          <div className="categories-toolbar">
            <div className="search-field">
              <Search size={16} strokeWidth={1.75} />
              <input
                aria-label="Search categories"
                placeholder="Search categories"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            <AdminFilterDropdown
              aria-label="Filter categories by status"
              className="status-filter"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "All", label: "All statuses" },
                { value: "Active", label: "Active" },
                { value: "Inactive", label: "Inactive" },
              ]}
            />
          </div>
        </div>

        <div className="categories-table-wrap">
          <table>
            <colgroup>
              <col style={{ width: isStaff ? "30%" : "22%" }} />
              <col style={{ width: isStaff ? "16%" : "12%" }} />
              <col style={{ width: isStaff ? "40%" : "30%" }} />
              <col style={{ width: isStaff ? "14%" : "12%" }} />
              {!isStaff && <col style={{ width: "24%" }} />}
            </colgroup>
            <thead>
              <tr>
                <th>Category Name</th>
                <th>Type</th>
                <th>Description</th>
                <th>Status</th>
                {!isStaff && <th>Actions</th>}
              </tr>
            </thead>
            <tbody aria-busy={loading}>
              {loading && (
                <SkeletonTableRows 
                  columns={isStaff ? 4 : 5} 
                  rows={5} 
                  widths={isStaff ? ["50%", "30%", "70%", "30%"] : ["50%", "30%", "70%", "30%", "60%"]} 
                />
              )}

              {!loading && categories.length === 0 && (
                <tr>
                  <td colSpan={isStaff ? 4 : 5} className="empty-state">No categories found.</td>
                </tr>
              )}

              {!loading && categories.length > 0 && visibleCategories.length === 0 && (
                <tr>
                  <td colSpan={isStaff ? 4 : 5} className="empty-state">No categories match your filters.</td>
                </tr>
              )}

              {!loading && visibleCategories.map((category) => (
                <tr key={category._id}>
                  <td className="category-name">
                    <div className="category-title-with-icon">
                      <CategoryNameIcon name={category.name} />
                      <span>{category.name}</span>
                    </div>
                  </td>
                  <td>
                    <span className={`type-badge ${getType(category, categories).toLowerCase()}`}>
                      {getType(category, categories)}
                    </span>
                  </td>
                  <td className="wrap category-description">{category.description || "—"}</td>
                  <td>
                    <span className={`status-badge ${category.status === "Active" ? "active" : "inactive"}`}>
                      {category.status}
                    </span>
                  </td>
                  {!isStaff && (
                    <td>
                      <div className="row-actions">
                        <button type="button" className="row-action" onClick={() => editCategory(category)}>
                          <Pencil size={13} strokeWidth={1.75} />
                          Edit
                        </button>
                        <button type="button" className="row-action" onClick={() => toggleStatus(category)}>
                          <Power size={13} strokeWidth={1.75} />
                          {category.status === "Active" ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          className="row-action danger"
                          onClick={() => deleteCategory(category)}
                        >
                          <Trash2 size={13} strokeWidth={1.75} />
                          Delete
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {deletingCategory && (
        <div className="category-delete-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !deleting) setDeletingCategory(null);
        }}>
          <section className="category-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="category-delete-title" aria-describedby="category-delete-description">
            <div className="category-delete-icon"><Trash2 size={20} /></div>
            <h2 id="category-delete-title">Delete category?</h2>
            <p id="category-delete-description">You are about to permanently delete this category. Categories that contain products cannot be deleted.</p>
            <div className="category-delete-details">
              <span>Category</span>
              <strong>{deletingCategory.name}</strong>
            </div>
            {deleteError && <p className="category-delete-error" role="alert">{deleteError}</p>}
            <div className="category-delete-actions">
              <button type="button" onClick={() => setDeletingCategory(null)} disabled={deleting}>Cancel</button>
              <button type="button" className="confirm" onClick={confirmDeleteCategory} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete category"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export default Categories;
