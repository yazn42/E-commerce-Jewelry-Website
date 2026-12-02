import { useEffect, useState } from "react";
import { Eye, EyeOff, Search, Trash2 } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { SkeletonTableRows } from "../../Components/admin/AdminSkeleton";
import "./AdminManagement.css";

const emptyForm = { name: "", email: "", phone: "", password: "", role: "admin", status: "Active" };
const mapUser = (user) => ({ ...user, id: user._id || user.id, status: user.isActive === false ? "Inactive" : "Active", role: user.role === "staff" ? "Staff" : "Admin" });
const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const passwordPattern = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{6,}$/;

function getCreatedTimestamp(user) {
  const createdAt = user.createdAt || user.created_at || user.creationDate || user.dateCreated;
  const parsedDate = createdAt ? Date.parse(createdAt) : NaN;
  if (Number.isFinite(parsedDate)) return parsedDate;

  const id = user._id || user.id;
  if (typeof id === "string" && /^[a-f\d]{24}$/i.test(id)) {
    return Number.parseInt(id.slice(0, 8), 16) * 1000;
  }
  return 0;
}

function getFieldError(field, value, isEditing) {
  const trimmedValue = value.trim();
  if (field === "name" && !trimmedValue) return "Name is required.";
  if (field === "email") {
    if (!trimmedValue) return "Email is required.";
    if (!emailPattern.test(trimmedValue) || trimmedValue.split("@")[0].includes("..")) {
      return "Enter a valid email address.";
    }
  }
  if (field === "phone") {
    if (!trimmedValue) return "Phone is required.";
    if (!/^[0-9]{10}$/.test(trimmedValue)) return "Enter exactly 10 digits using numbers only.";
  }
  if (field === "role" && !value) return "Select a role.";
  if (field === "status" && !value) return "Select a status.";
  if (field === "password" && !isEditing && !passwordPattern.test(value)) {
    return "Use at least 6 characters, including a letter, a number, and a special character.";
  }
  return "";
}

function AdminManagement() {
  const [admins, setAdmins] = useState([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [viewingAdmin, setViewingAdmin] = useState(null);
  const [deletingAdmin, setDeletingAdmin] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [formData, setFormData] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [error, setError] = useState("");

  const loadUsers = async () => {
    setLoading(true); setError("");
    try {
      const [adminsResult, staffResult] = await Promise.all([api.get("/admin/admins"), api.get("/admin/staff")]);
      const users = [...(adminsResult || []), ...(staffResult || [])]
        .map((user, index) => ({ user: mapUser(user), index, createdAt: getCreatedTimestamp(user) }))
        .sort((a, b) => b.createdAt - a.createdAt || a.index - b.index)
        .map(({ user }) => user);
      setAdmins(users);
    } catch (err) { setError(errorMessage(err)); }
    finally { setLoading(false); }
  };
  useEffect(() => { const timer = setTimeout(loadUsers, 0); return () => clearTimeout(timer); }, []);
  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormData((previous) => ({ ...previous, [name]: value }));
    setFieldErrors((previous) => ({
      ...previous,
      [name]: value ? getFieldError(name, value, Boolean(editingAdmin)) : "",
    }));
    setSubmitError("");
  };
  const handleBlur = (event) => {
    const { name, value } = event.target;
    setFieldErrors((previous) => ({
      ...previous,
      [name]: getFieldError(name, value, Boolean(editingAdmin)),
    }));
  };
  const handleCreate = () => { setEditingAdmin(null); setFormData(emptyForm); setShowPassword(false); setFieldErrors({}); setSubmitError(""); setShowForm(true); };
  const handleEdit = (admin) => {
    setEditingAdmin(admin);
    setShowPassword(false);
    setFieldErrors({});
    setSubmitError("");
    setFormData({ name: admin.name || "", email: admin.email || "", phone: admin.phone || "", password: "", role: admin.role.toLowerCase(), status: admin.status });
    setShowForm(true);
  };
  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitError("");
    const name = formData.name.trim();
    const email = formData.email.trim();
    const phone = formData.phone.trim();
    const errors = {
      name: getFieldError("name", name, Boolean(editingAdmin)),
      email: getFieldError("email", email, Boolean(editingAdmin)),
      phone: getFieldError("phone", phone, Boolean(editingAdmin)),
      role: getFieldError("role", formData.role, Boolean(editingAdmin)),
      status: getFieldError("status", formData.status, Boolean(editingAdmin)),
      ...(!editingAdmin && {
        password: getFieldError("password", formData.password, false),
      }),
    };
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) {
      return;
    }
    setSaving(true);
    try {
      if (editingAdmin) {
        const result = await api.put(`/admin/users/${editingAdmin.id}`, { name, email, phone });
        const updated = mapUser({ ...editingAdmin, ...(result?.user || result), name, email, phone });
        setAdmins((users) => users.map((user) => user.id === editingAdmin.id ? { ...user, ...updated } : user));
        if (formData.status !== editingAdmin.status) await api.patch(`/admin/users/${editingAdmin.id}/status`, { isActive: formData.status === "Active" });
        setAdmins((users) => users.map((user) => user.id === editingAdmin.id ? { ...user, status: formData.status } : user));
      } else {
        const created = await api.post("/admin/create", { name, email, phone, password: formData.password, role: formData.role });
        const createdUser = created?.user || created?.admin || created;
        if (createdUser?._id || createdUser?.id) {
          setAdmins((users) => [...users, mapUser(createdUser)]);
        }
      }
      setShowForm(false);
      setEditingAdmin(null);
      setFormData(emptyForm);
      setShowPassword(false);
      setFieldErrors({});
      if (!editingAdmin) await loadUsers();
    } catch (err) { setSubmitError(errorMessage(err)); }
    finally { setSaving(false); }
  };
  const handleDelete = (admin) => {
    setDeleteError("");
    setDeletingAdmin(admin);
  };
  const confirmDelete = async () => {
    if (!deletingAdmin) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api.delete(`/admin/users/${deletingAdmin.id}`);
      setAdmins((users) => users.filter((user) => user.id !== deletingAdmin.id));
      setDeletingAdmin(null);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };
  const query = search.trim().toLowerCase();
  const visibleAdmins = admins.filter((admin) =>
    [admin.name, admin.email, admin.phone, admin.role, admin.status]
      .some((value) => String(value || "").toLowerCase().includes(query))
  );

  return <div className="admin-management-page" aria-busy={loading}>
    <div className="admin-management-header"><div><h1>Admin Management</h1><p>Create, manage and assign administrators</p></div><button className="create-admin-btn" onClick={handleCreate}>+ Create Admin</button></div>
    {error && <div className="error-message">{error}</div>}
    <div className={`admin-table-container${loading ? " admin-loading-table" : ""}`}>
      <div className="admin-table-toolbar">
        <label className="admin-search-field">
          <Search size={16} strokeWidth={1.75} />
          <input
            aria-label="Search accounts"
            placeholder="Search name, email, phone or role"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <span>{visibleAdmins.length} accounts</span>
      </div>
      <table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody aria-busy={loading}>
      {loading ? <SkeletonTableRows columns={6} rows={5} widths={["70%", "72%", "65%", "40%", "40%", "85%"]} /> : visibleAdmins.length ? visibleAdmins.map((admin) => <tr key={admin.id}><td><strong>{admin.name}</strong></td><td>{admin.email || "—"}</td><td>{admin.phone || "—"}</td><td><span className={`role-badge ${admin.role.toLowerCase() === "staff" ? "staff-role" : "admin-role"}`}>{admin.role}</span></td><td><span className={`admin-status ${admin.status === "Active" ? "active" : "inactive"}`}>{admin.status}</span></td><td><div className="admin-actions"><button className="view-btn" onClick={() => setViewingAdmin(admin)}><Eye size={16} strokeWidth={2} />View</button><button className="edit-btn" onClick={() => handleEdit(admin)}>Edit</button><button className="delete-btn" onClick={() => handleDelete(admin)}>Delete</button></div></td></tr>) : <tr><td colSpan="6">{admins.length ? "No accounts match your search." : "No administrators found."}</td></tr>}
    </tbody></table></div>
    {showForm && <div className="modal-overlay"><div className="admin-modal"><div className="modal-header"><h2>{editingAdmin ? "Update Admin" : "Create Admin"}</h2><button className="close-btn" onClick={() => setShowForm(false)}>×</button></div><form onSubmit={handleSubmit} autoComplete="off" noValidate>
      <div className="admin-form-field">
        <label htmlFor="admin-form-name">Name</label>
        <input id="admin-form-name" name="name" value={formData.name} onChange={handleChange} onBlur={handleBlur} placeholder="Name" aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? "admin-form-name-error" : undefined} />
        {fieldErrors.name && <p className="admin-field-error" id="admin-form-name-error" role="alert">{fieldErrors.name}</p>}
      </div>
      <div className="admin-form-field">
        <label htmlFor="admin-form-email">Email</label>
        <input id="admin-form-email" type="email" name="email" value={formData.email} onChange={handleChange} onBlur={handleBlur} autoComplete="off" placeholder="Email" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? "admin-form-email-error" : undefined} />
        {fieldErrors.email && <p className="admin-field-error" id="admin-form-email-error" role="alert">{fieldErrors.email}</p>}
      </div>
      <div className="admin-form-field">
        <label htmlFor="admin-form-phone">Phone</label>
        <input id="admin-form-phone" type="text" inputMode="numeric" name="phone" value={formData.phone} onChange={handleChange} onBlur={handleBlur} placeholder="Phone" aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? "admin-form-phone-error" : undefined} />
        {fieldErrors.phone && <p className="admin-field-error" id="admin-form-phone-error" role="alert">{fieldErrors.phone}</p>}
      </div>
      <div className="admin-form-field">
        <label htmlFor="admin-form-role">Role</label>
        <select id="admin-form-role" name="role" value={formData.role} onChange={handleChange} onBlur={handleBlur} disabled={Boolean(editingAdmin)} aria-invalid={Boolean(fieldErrors.role)} aria-describedby={fieldErrors.role ? "admin-form-role-error" : undefined}>
          <option value="">Select role</option><option value="admin">Admin</option><option value="staff">Staff</option>
        </select>
        {fieldErrors.role && <p className="admin-field-error" id="admin-form-role-error" role="alert">{fieldErrors.role}</p>}
      </div>
      {!editingAdmin && <div className="admin-form-field">
        <label htmlFor="admin-form-password">Password</label>
        <div className="admin-modal-password-input">
          <input id="admin-form-password" type={showPassword ? "text" : "password"} name="password" value={formData.password} onChange={handleChange} onBlur={handleBlur} autoComplete="new-password" placeholder="Password" aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? "admin-form-password-error" : undefined} />
          <button type="button" className="admin-modal-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
        {fieldErrors.password && <p className="admin-field-error" id="admin-form-password-error" role="alert">{fieldErrors.password}</p>}
      </div>}
      <div className="admin-form-field">
        <label htmlFor="admin-form-status">Status</label>
        <select id="admin-form-status" name="status" value={formData.status} onChange={handleChange} onBlur={handleBlur} aria-invalid={Boolean(fieldErrors.status)} aria-describedby={fieldErrors.status ? "admin-form-status-error" : undefined}>
          <option value="">Select status</option><option>Active</option><option>Inactive</option>
        </select>
        {fieldErrors.status && <p className="admin-field-error" id="admin-form-status-error" role="alert">{fieldErrors.status}</p>}
      </div>
      {submitError && <p className="admin-form-alert" role="alert">{submitError}</p>}
      <button type="submit" className="save-admin-btn" disabled={saving}>{saving ? "Saving..." : editingAdmin ? "Update Admin" : "Create Admin"}</button>
    </form></div></div>}
    {viewingAdmin && <div className="modal-overlay"><div className="admin-modal"><div className="modal-header"><h2>Admin Details</h2><button className="close-btn" onClick={() => setViewingAdmin(null)}>×</button></div><div className="admin-details"><p><strong>Name:</strong> {viewingAdmin.name}</p><p><strong>Email:</strong> {viewingAdmin.email || "—"}</p><p><strong>Phone:</strong> {viewingAdmin.phone || "—"}</p><p><strong>Role:</strong> {viewingAdmin.role}</p><p><strong>Status:</strong> {viewingAdmin.status}</p></div></div></div>}
    {deletingAdmin && <div className="modal-overlay admin-delete-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !deleting) setDeletingAdmin(null);
    }}>
      <section className="admin-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="admin-delete-title" aria-describedby="admin-delete-description">
        <div className="admin-delete-icon"><Trash2 size={20} /></div>
        <h2 id="admin-delete-title">Delete account?</h2>
        <p id="admin-delete-description">This will permanently remove this account. This action cannot be undone.</p>
        <dl className="admin-delete-details">
          <div><dt>Name</dt><dd>{deletingAdmin.name || "—"}</dd></div>
          <div><dt>Email</dt><dd>{deletingAdmin.email || "—"}</dd></div>
          <div><dt>Role</dt><dd>{deletingAdmin.role}</dd></div>
        </dl>
        {deleteError && <p className="admin-form-alert" role="alert">{deleteError}</p>}
        <div className="admin-delete-actions">
          <button type="button" className="admin-delete-cancel" onClick={() => setDeletingAdmin(null)} disabled={deleting}>Cancel</button>
          <button type="button" className="admin-delete-confirm" onClick={confirmDelete} disabled={deleting}>
            {deleting ? "Deleting..." : "Delete account"}
          </button>
        </div>
      </section>
    </div>}
  </div>;
}
export default AdminManagement;
