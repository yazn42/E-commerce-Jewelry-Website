import { useEffect, useMemo, useState } from "react";
import { Search, Eye, X, Pencil, Trash2, Plus } from "lucide-react";
import { formatCurrency, isCouponValid } from "../../utils/couponUtils";
import { api, errorMessage } from "../../lib/api";
import { SkeletonBlock, SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import "./Coupons.css";

const emptyForm = { code: "", discountType: "Percentage", discountValue: "", usageLimit: "", usageUnlimited: true, expiryDate: "", status: "Active" };

function getTodayDateInputValue() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mapCoupon(raw) {
  const type = raw.discountType === "fixed" ? "Fixed" : "Percentage";
  return {
    ...raw,
    id: raw._id || raw.id,
    code: raw.code || "",
    discountType: type,
    discountValue: Number(raw.discountValue || 0),
    usageLimit: raw.usageLimit ?? null,
    used: Number(raw.usedCount || raw.used || 0),
    expiryDate: raw.validUntil ? String(raw.validUntil).slice(0, 10) : raw.expiryDate || "",
    status: raw.isActive === false ? "Inactive" : "Active",
  };
}

function Coupons() {
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [selectedCoupon, setSelectedCoupon] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [formData, setFormData] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [deletingCoupon, setDeletingCoupon] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const todayDate = getTodayDateInputValue();

  const loadCoupons = async () => {
    setLoading(true); setError("");
    try {
      const result = await api.get("/admin/coupons");
      setCoupons((result?.coupons || result || []).map(mapCoupon));
    } catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  };
  useEffect(() => { const timer = setTimeout(loadCoupons, 0); return () => clearTimeout(timer); }, []);

  const counts = useMemo(() => {
    let active = 0;
    coupons.forEach((coupon) => {
      if (isCouponValid(coupon)) active += 1;
    });
    return {
      total: coupons.length,
      active,
      inactive: coupons.length - active,
    };
  }, [coupons]);

  const filteredCoupons = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();
    return coupons.filter((coupon) => {
      const valid = isCouponValid(coupon);
      if (statusFilter === "Active" && !valid) return false;
      if (statusFilter === "Inactive" && valid) return false;
      if (search && ![coupon.code, coupon.discountType, coupon.status].some((value) => value.toLowerCase().includes(search))) {
        return false;
      }
      return true;
    });
  }, [coupons, searchTerm, statusFilter]);

  const handleAddCoupon = () => { setEditingCoupon(null); setFormData(emptyForm); setFormError(""); setFieldErrors({}); setShowForm(true); };
  const handleEditCoupon = (coupon) => {
    setEditingCoupon(coupon);
    setFormData({ code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue, usageLimit: coupon.usageLimit ?? "", usageUnlimited: coupon.usageLimit == null, expiryDate: coupon.expiryDate || "", status: coupon.status });
    setFormError(""); setFieldErrors({}); setSelectedCoupon(null); setShowForm(true);
  };
  const validateField = (field, value = formData[field], discountType = formData.discountType) => {
    if (field === "code" && !String(value).trim()) return "Coupon name/code is required.";
    if (field === "discountValue") {
      const amount = Number(value);
      if (value === "" || !Number.isFinite(amount) || amount < 0) return "Enter a valid discount amount.";
      if (discountType === "Percentage" && amount > 100) return "Percentage discount cannot exceed 100%.";
    }
    if (field === "usageLimit" && !formData.usageUnlimited) {
      const limit = Number(value);
      if (value === "" || !Number.isInteger(limit) || limit < 1) return "Enter a whole number total usage limit of 1 or more (or select Unlimited).";
    }
    if (field === "expiryDate") {
      if (!value) return "Expiry date is required.";
      if (value < todayDate && (!editingCoupon || value !== editingCoupon.expiryDate)) return "Expiry date cannot be before today.";
    }
    if (field === "discountType" && !value) return "Select a discount type.";
    if (field === "status" && !value) return "Select a status.";
    return "";
  };
  const handleChange = (event) => {
    const { name, value } = event.target;
    const nextFormData = { ...formData, [name]: value };
    setFormData(nextFormData);
    setFieldErrors((previous) => ({
      ...previous,
      [name]: validateField(name, value, nextFormData.discountType),
      ...(name === "discountType" && previous.discountValue
        ? { discountValue: validateField("discountValue", nextFormData.discountValue, nextFormData.discountType) }
        : {}),
    }));
    setFormError("");
  };
  const handleFieldBlur = (event) => {
    const { name, value } = event.target;
    setFieldErrors((previous) => ({ ...previous, [name]: validateField(name, value) }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    const code = formData.code.trim();
    const discountValue = Number(formData.discountValue);
    const usageLimit = formData.usageUnlimited ? null : (formData.usageLimit ? Number(formData.usageLimit) : null);
    const errors = Object.fromEntries(
      ["code", "discountType", "discountValue", "usageLimit", "expiryDate", "status"]
        .map((field) => [field, validateField(field)])
    );
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) {
      return;
    }
    setSaving(true);
    setError("");
    const body = {
      ...(!editingCoupon && { code: code.toUpperCase() }),
      discountType: formData.discountType.toLowerCase(),
      discountValue,
      usageLimit,
      validUntil: formData.expiryDate,
    };
    try {
      const result = editingCoupon
        ? await api.put(`/admin/coupons/${editingCoupon.id}`, body)
        : await api.post("/admin/coupons", body);
      if (editingCoupon && formData.status !== editingCoupon.status) {
        await api.patch(`/admin/coupons/${editingCoupon.id}/status`, { isActive: formData.status === "Active" });
      }
      const savedResult = result?.coupon || result;
      setShowForm(false);
      setEditingCoupon(null);
      setFormError("");
      if (savedResult?._id || savedResult?.id) {
        const saved = { ...mapCoupon(savedResult), status: formData.status };
        setCoupons((previous) => editingCoupon ? previous.map((coupon) => coupon.id === saved.id ? saved : coupon) : [saved, ...previous]);
      } else {
        await loadCoupons();
      }
    } catch (err) { setFormError(errorMessage(err)); }
    finally { setSaving(false); }
  };
  const handleDeleteCoupon = async () => {
    if (!deletingCoupon) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api.delete(`/admin/coupons/${deletingCoupon.id}`);
      setCoupons((previous) => previous.filter((coupon) => coupon.id !== deletingCoupon.id));
      setSelectedCoupon(null);
      setDeletingCoupon(null);
    } catch (err) { setDeleteError(errorMessage(err)); }
    finally { setDeleting(false); }
  };
  const closeForm = () => { setShowForm(false); setEditingCoupon(null); setFormError(""); setFieldErrors({}); };
  return (
    <div className="coupons-page">
      <div className="coupons-header">
        <div>
          <h1>Coupons</h1>
          <p>Create and manage discount coupons for your customers.</p>
        </div>
        <button className="add-coupon-btn" onClick={handleAddCoupon}>
          <Plus size={15} />
          Create Coupon
        </button>
      </div>
      {error && <div className="error-message">{error}</div>}
      {!showForm && <div className="coupons-card">
        <div className="coupon-toolbar">
          <div className="coupon-search">
            <Search size={16} />
            <input placeholder="Search coupons by code or status..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
          </div>
          <div className="coupon-filter-tabs" role="tablist" aria-label="Coupon status filter">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === "All"}
              className={`coupon-filter-tab ${statusFilter === "All" ? "active" : ""}`}
              onClick={() => setStatusFilter("All")}
            >
              All <span className="tab-badge">{counts.total}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === "Active"}
              className={`coupon-filter-tab ${statusFilter === "Active" ? "active" : ""}`}
              onClick={() => setStatusFilter("Active")}
            >
              Active <span className="tab-badge active-badge">{counts.active}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === "Inactive"}
              className={`coupon-filter-tab ${statusFilter === "Inactive" ? "active" : ""}`}
              onClick={() => setStatusFilter("Inactive")}
            >
              Expired / Inactive <span className="tab-badge">{counts.inactive}</span>
            </button>
          </div>
          <div className="coupon-count">
            {loading ? <SkeletonBlock className="coupon-count-skeleton" width="120px" height="18px" /> : <span>Showing {filteredCoupons.length} of {coupons.length} ({counts.active} active)</span>}
          </div>
        </div>
        <div className="table-container">
          <table>
            <colgroup>
              <col style={{ width: "26%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "15%" }} />
              <col style={{ width: "15%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "16%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>Coupon</th>
                <th>Discount</th>
                <th>Usage</th>
                <th>Expiry</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody aria-busy={loading}>
          {loading ? <SkeletonTableRows columns={6} rows={5} widths={["65%", "42%", "48%", "40%", "38%", "74%"]} /> : filteredCoupons.length ? filteredCoupons.map((coupon) => {
            const valid = isCouponValid(coupon);
            return <tr key={coupon.id}><td><div className="coupon-main"><strong className="coupon-code">{coupon.code}</strong><span>{coupon.discountType}</span></div></td><td><span className="coupon-value">{coupon.discountType === "Percentage" ? `${coupon.discountValue}%` : formatCurrency(coupon.discountValue)}</span></td><td><span className="coupon-usage">{coupon.used}{coupon.usageLimit != null ? ` / ${coupon.usageLimit}` : " / Unlimited"}</span></td><td><span className="coupon-date">{coupon.expiryDate || "—"}</span></td><td><span className={`coupon-status ${valid ? "active" : "inactive"}`}>{valid ? "Active" : coupon.status === "Active" ? "Expired" : "Inactive"}</span></td><td><div className="coupon-row-actions"><button className="coupon-view-btn" onClick={() => setSelectedCoupon(coupon)}><Eye size={14} />View</button><button className="coupon-row-delete-btn" onClick={() => { setDeleteError(""); setDeletingCoupon(coupon); }}><Trash2 size={14} />Delete</button></div></td></tr>;
          }) : <tr><td colSpan="6" className="empty-row">No coupons found</td></tr>}
        </tbody></table></div>
      </div>}
      {showForm && <div className="coupon-form-card"><div className="form-header"><div><p className="page-label">{editingCoupon ? "Edit Coupon" : "New Coupon"}</p><h2>{editingCoupon ? "Edit Coupon" : "Create Coupon"}</h2></div><button className="close-btn" onClick={closeForm}><X size={17} /></button></div>
        <form onSubmit={handleSubmit} noValidate><div className="form-grid">
          <div className="form-group">
            <label htmlFor="coupon-code">Coupon Name / Code</label>
            <input id="coupon-code" name="code" value={formData.code} onChange={handleChange} onBlur={handleFieldBlur} placeholder="Coupon name" required disabled={Boolean(editingCoupon)} aria-invalid={Boolean(fieldErrors.code)} aria-describedby={fieldErrors.code ? "coupon-code-error" : undefined} />
            {fieldErrors.code && <small className="coupon-field-error" id="coupon-code-error" role="alert">{fieldErrors.code}</small>}
          </div>
          <div className="form-group">
            <label htmlFor="coupon-discount-type">Discount Type</label>
            <select id="coupon-discount-type" name="discountType" value={formData.discountType} onChange={handleChange} onBlur={handleFieldBlur} required aria-invalid={Boolean(fieldErrors.discountType)} aria-describedby={fieldErrors.discountType ? "coupon-discount-type-error" : undefined}>
              <option value="">Select discount type</option><option value="Percentage">Percentage off</option><option value="Fixed">Fixed amount off</option>
            </select>
            {fieldErrors.discountType && <small className="coupon-field-error" id="coupon-discount-type-error" role="alert">{fieldErrors.discountType}</small>}
          </div>
          <div className="form-group">
            <label htmlFor="coupon-discount-value">Discount Value ({formData.discountType === "Percentage" ? "%" : "₹"})</label>
            <input id="coupon-discount-value" type="number" name="discountValue" value={formData.discountValue} onChange={handleChange} onBlur={handleFieldBlur} min="0" max={formData.discountType === "Percentage" ? "100" : undefined} step="any" required aria-invalid={Boolean(fieldErrors.discountValue)} aria-describedby={fieldErrors.discountValue ? "coupon-discount-value-error" : undefined} />
            {fieldErrors.discountValue && <small className="coupon-field-error" id="coupon-discount-value-error" role="alert">{fieldErrors.discountValue}</small>}
          </div>
          <div className="form-group">
            <label htmlFor="coupon-usage-mode">Usage Limit</label>
            <select
              id="coupon-usage-mode"
              value={formData.usageUnlimited ? "unlimited" : "limited"}
              onChange={(event) => {
                const usageUnlimited = event.target.value === "unlimited";
                setFormData((current) => ({
                  ...current,
                  usageUnlimited,
                  usageLimit: usageUnlimited ? "" : (current.usageLimit || "100"),
                }));
                setFieldErrors((current) => ({ ...current, usageLimit: "" }));
              }}
            >
              <option value="unlimited">Unlimited (Reusable by all customers)</option>
              <option value="limited">Total usage limit (Across all customers)</option>
            </select>
            {!formData.usageUnlimited && (
              <div className="coupon-usage-limit-input">
                <input
                  id="coupon-usage-limit"
                  type="number"
                  name="usageLimit"
                  value={formData.usageLimit}
                  onChange={handleChange}
                  onBlur={handleFieldBlur}
                  min="1"
                  step="1"
                  required
                  aria-invalid={Boolean(fieldErrors.usageLimit)}
                  aria-describedby={fieldErrors.usageLimit ? "coupon-usage-limit-error" : undefined}
                  placeholder="Total redemptions across all customers"
                />
                {fieldErrors.usageLimit && (
                  <small className="coupon-field-error" id="coupon-usage-limit-error" role="alert">
                    {fieldErrors.usageLimit}
                  </small>
                )}
              </div>
            )}
            <small className="coupon-field-helper">
              {formData.usageUnlimited
                ? "This coupon can be used by multiple customers repeatedly without redemption limits."
                : "Coupon will become invalid once total orders across all customers reaches this limit."}
            </small>
          </div>
          <div className="form-group">
            <label htmlFor="coupon-expiry-date">Expiry Date</label>
            <input id="coupon-expiry-date" type="date" name="expiryDate" value={formData.expiryDate} onChange={handleChange} onBlur={handleFieldBlur} min={todayDate} required aria-invalid={Boolean(fieldErrors.expiryDate)} aria-describedby={fieldErrors.expiryDate ? "coupon-expiry-date-error" : undefined} />
            {fieldErrors.expiryDate && <small className="coupon-field-error" id="coupon-expiry-date-error" role="alert">{fieldErrors.expiryDate}</small>}
          </div>
          <div className="form-group">
            <label htmlFor="coupon-status">Status</label>
            <select id="coupon-status" name="status" value={formData.status} onChange={handleChange} onBlur={handleFieldBlur} required aria-invalid={Boolean(fieldErrors.status)} aria-describedby={fieldErrors.status ? "coupon-status-error" : undefined}>
              <option value="">Select status</option><option value="Active">Active</option><option value="Inactive">Inactive</option>
            </select>
            {fieldErrors.status && <small className="coupon-field-error" id="coupon-status-error" role="alert">{fieldErrors.status}</small>}
          </div>
        </div>{formError && <p className="coupon-form-error" role="alert">{formError}</p>}<div className="form-actions"><button type="button" className="cancel-btn" onClick={closeForm}>Cancel</button><button type="submit" className="save-btn" disabled={saving}>{saving ? "Saving..." : editingCoupon ? "Update Coupon" : "Create Coupon"}</button></div></form>
      </div>}
      {selectedCoupon && <div className="coupon-modal-overlay" onClick={() => setSelectedCoupon(null)}><div className="coupon-modal" onClick={(event) => event.stopPropagation()}><div className="coupon-modal-header"><div><p className="page-label">Coupon Details</p><h2>{selectedCoupon.code}</h2></div><button className="modal-close-btn" onClick={() => setSelectedCoupon(null)}><X size={17} /></button></div><div className="coupon-detail-grid"><div className="coupon-detail-item"><span>Coupon Code</span><strong>{selectedCoupon.code}</strong></div><div className="coupon-detail-item"><span>Discount Type</span><strong>{selectedCoupon.discountType}</strong></div><div className="coupon-detail-item"><span>Discount</span><strong>{selectedCoupon.discountType === "Percentage" ? `${selectedCoupon.discountValue}%` : formatCurrency(selectedCoupon.discountValue)}</strong></div><div className="coupon-detail-item"><span>Usage</span><strong>{selectedCoupon.used}{selectedCoupon.usageLimit != null ? ` / ${selectedCoupon.usageLimit}` : " / Unlimited"}</strong></div><div className="coupon-detail-item"><span>Expiry Date</span><strong>{selectedCoupon.expiryDate || "—"}</strong></div><div className="coupon-detail-item"><span>Status</span><span className={`coupon-status ${isCouponValid(selectedCoupon) ? "active" : "inactive"}`}>{selectedCoupon.status}</span></div></div><div className="coupon-modal-actions"><button className="modal-edit-btn" onClick={() => handleEditCoupon(selectedCoupon)}><Pencil size={14} />Edit Coupon</button><button className="modal-delete-btn" onClick={() => { setDeleteError(""); setDeletingCoupon(selectedCoupon); }}><Trash2 size={14} />Delete Coupon</button></div></div></div>}
      {deletingCoupon && <div className="coupon-modal-overlay coupon-delete-overlay" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) setDeletingCoupon(null);
      }}>
        <section className="coupon-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="coupon-delete-title" aria-describedby="coupon-delete-description">
          <div className="coupon-delete-icon"><Trash2 size={20} /></div>
          <h2 id="coupon-delete-title">Delete coupon?</h2>
          <p id="coupon-delete-description">This will permanently delete this coupon. This action cannot be undone.</p>
          <dl className="coupon-delete-details">
            <div><dt>Coupon</dt><dd>{deletingCoupon.code}</dd></div>
            <div><dt>Discount</dt><dd>{deletingCoupon.discountType === "Percentage" ? `${deletingCoupon.discountValue}%` : formatCurrency(deletingCoupon.discountValue)}</dd></div>
            <div><dt>Expiry Date</dt><dd>{deletingCoupon.expiryDate || "—"}</dd></div>
          </dl>
          {deleteError && <p className="coupon-form-error" role="alert">{deleteError}</p>}
          <div className="coupon-delete-actions">
            <button type="button" onClick={() => setDeletingCoupon(null)} disabled={deleting}>Cancel</button>
            <button type="button" className="confirm" onClick={handleDeleteCoupon} disabled={deleting}>{deleting ? "Deleting..." : "Delete coupon"}</button>
          </div>
        </section>
      </div>}
    </div>
  );
}
export default Coupons;