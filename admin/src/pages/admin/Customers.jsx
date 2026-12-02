import { useEffect, useMemo, useState } from "react";
import { Search, ArrowUpDown, Users, UserCheck, UserX, ShoppingBag } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import { api, errorMessage } from "../../lib/api";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";
import "./Customers.css";

const SORT_COLUMNS = [
  { key: "name", label: "Customer" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "createdDate", label: "Account Created" },
  { key: "orders", label: "Orders" },
  { key: "status", label: "Status" },
];

function Customers() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState("asc");
  const [confirmingStatus, setConfirmingStatus] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState("");

  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";

  const mapCustomer = (customer) => ({
    id: customer._id,
    name: customer.name || "Unnamed customer",
    email: customer.email || "",
    phone: customer.phone || "—",
    createdDate: customer.createdAt
      ? new Date(customer.createdAt).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—",
    orders: customer.orderCount ?? 0,
    status: customer.isActive === false ? "Inactive" : "Active",
    isActive: customer.isActive !== false,
    address: customer.address,
  });

  const [staffStats, setStaffStats] = useState({
    totalCustomers: 0,
    activeCustomers: 0,
    inactiveCustomers: 0,
    totalOrders: 0,
  });

  // Initial load: For admin, load all customers. For staff, load overview stats cards only.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    if (isStaff) {
      // Staff only sees customer records upon searching.
      // Load overall count and orders for the stats cards.
      Promise.all([
        api.get("/staff/customers?limit=1").catch(() => null),
        api.get("/staff/orders/all").catch(() => null),
      ])
        .then(([customersRes, ordersRes]) => {
          if (cancelled) return;
          const totalCust = customersRes?.pagination?.total ?? 0;
          const ordersList = ordersRes?.orders || [];
          setStaffStats({
            totalCustomers: totalCust,
            activeCustomers: totalCust,
            inactiveCustomers: 0,
            totalOrders: ordersList.length,
          });
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    // Admin load
    api
      .get("/admin/customers")
      .then((response) => {
        if (cancelled) return;
        const raw = Array.isArray(response) ? response : response.customers || [];
        const mapped = raw.map(mapCustomer);
        setCustomers(mapped);

        mapped.forEach((customer) => {
          api
            .get(`/admin/customers/${customer.id}`)
            .then((details) => {
              if (cancelled) return;
              const count = details.stats?.totalOrders ?? 0;
              setCustomers((prev) =>
                prev.map((c) => (c.id === customer.id ? { ...c, orders: count } : c))
              );
            })
            .catch(() => {});
        });
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isStaff]);

  // For staff: search by name, email, or phone triggers targeted lookup
  useEffect(() => {
    if (!isStaff) return;

    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setCustomers([]);
      setError("");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    const timer = setTimeout(async () => {
      try {
        const query = encodeURIComponent(trimmed);
        const isEmailLike = trimmed.includes("@");
        const cleanPhone = trimmed.replace(/\D/g, "");
        const isPhoneLike = /^[+0-9\s()-]{3,}$/.test(trimmed);

        let lookups = [];
        if (isEmailLike) {
          lookups = [api.get(`/staff/customers/lookup?email=${query}`)];
        } else if (isPhoneLike && cleanPhone.length >= 3) {
          lookups = [
            api.get(`/staff/customers/lookup?phone=${encodeURIComponent(cleanPhone)}`),
            api.get(`/staff/customers/lookup?phone=${query}`),
            api.get(`/staff/customers/lookup?name=${query}`),
          ];
        } else {
          lookups = [
            api.get(`/staff/customers/lookup?name=${query}`),
            api.get(`/staff/customers/lookup?email=${query}`),
            api.get(`/staff/customers/lookup?phone=${query}`),
          ];
        }

        const responses = await Promise.allSettled(lookups);
        if (cancelled) return;

        const allMatched = [];
        const seenIds = new Set();

        responses.forEach((res) => {
          if (res.status === "fulfilled" && res.value) {
            const list = Array.isArray(res.value)
              ? res.value
              : res.value.customers || [];
            list.forEach((item) => {
              if (item && item._id && !seenIds.has(String(item._id))) {
                seenIds.add(String(item._id));
                allMatched.push(item);
              }
            });
          }
        });

        const mapped = allMatched.map(mapCustomer);
        setCustomers(mapped);

        // Fetch order counts for the matched customers from staff orders
        if (mapped.length > 0) {
          api
            .get("/staff/orders/all")
            .then((ordersRes) => {
              if (cancelled) return;
              const ordersList = ordersRes?.orders || [];
              const countMap = {};
              ordersList.forEach((order) => {
                const uid = String(order.userId?._id || order.userId || "");
                if (uid) countMap[uid] = (countMap[uid] || 0) + 1;
              });
              setCustomers((prev) =>
                prev.map((c) => ({
                  ...c,
                  orders: countMap[String(c.id)] ?? c.orders,
                }))
              );
            })
            .catch(() => {});
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm, isStaff]);

  const openCustomer = async (customer) => {
    setSelectedCustomer(customer);
    try {
      if (!isStaff) {
        const details = await api.get(`/admin/customers/${customer.id}`);
        setSelectedCustomer({
          ...customer,
          ...details.customer,
          orders: details.stats?.totalOrders ?? customer.orders,
          totalSpent: details.stats?.totalSpent,
          recentOrders: details.recentOrders,
        });
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  /*
   * Activating / deactivating an account asks for confirmation first.
   * Errors are shown inside the confirmation dialog, so a failed update
   * never replaces the customer list.
   */
  const requestStatusChange = () => {
    setStatusError("");
    setConfirmingStatus(true);
  };

  const closeStatusConfirm = () => {
    if (updatingStatus) return;
    setConfirmingStatus(false);
    setStatusError("");
  };

  const toggleCustomerStatus = async () => {
    const isActive = !selectedCustomer.isActive;
    setUpdatingStatus(true);
    setStatusError("");
    try {
      const response = await api.patch(`/admin/customers/${selectedCustomer.id}/status`, { isActive });
      const updatedActive = response.isActive ?? response.customer?.isActive ?? isActive;
      const update = (customer) => customer.id === selectedCustomer.id ? { ...customer, isActive: updatedActive, status: updatedActive ? "Active" : "Inactive" } : customer;
      setCustomers((current) => current.map(update));
      setSelectedCustomer((customer) => ({ ...customer, ...update(customer) }));
      setConfirmingStatus(false);
    } catch (err) {
      setStatusError(errorMessage(err));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filteredCustomers = customers.filter((customer) => {
    const query = searchTerm.toLowerCase().trim();
    const cleanQueryPhone = query.replace(/\D/g, "");
    const cleanCustomerPhone = String(customer.phone || "").replace(/\D/g, "");

    const matchesSearch =
      !query ||
      customer.name.toLowerCase().includes(query) ||
      customer.email.toLowerCase().includes(query) ||
      customer.phone.toLowerCase().includes(query) ||
      (cleanQueryPhone.length >= 3 && cleanCustomerPhone.includes(cleanQueryPhone));

    const matchesStatus =
      statusFilter === "All" || customer.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const sortedCustomers = useMemo(() => {
    return [...filteredCustomers].sort((a, b) => {
      let valueA = a[sortKey];
      let valueB = b[sortKey];

      if (sortKey === "createdDate") {
        valueA = new Date(a.createdDate).getTime();
        valueB = new Date(b.createdDate).getTime();
      } else if (typeof valueA === "string") {
        valueA = valueA.toLowerCase();
        valueB = valueB.toLowerCase();
      }

      if (valueA < valueB) return sortDir === "asc" ? -1 : 1;
      if (valueA > valueB) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredCustomers, sortKey, sortDir]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const totalCustomers = isStaff ? staffStats.totalCustomers : customers.length;
  const activeCustomers = isStaff
    ? staffStats.activeCustomers
    : customers.filter((c) => c.status === "Active").length;
  const inactiveCustomers = isStaff
    ? staffStats.inactiveCustomers
    : customers.filter((c) => c.status === "Inactive").length;
  const totalOrders = isStaff
    ? staffStats.totalOrders
    : customers.reduce((sum, c) => sum + c.orders, 0);

  return (
    <div className="adm-page">

      {/* Header */}
      <div className="adm-header">
        <h1>Customers</h1>
        <p>View and manage registered customers</p>
      </div>

      {/* Stats */}
      <div className="adm-stats">

        <div className="adm-stat-card">
          <div className="adm-stat-icon">
            <Users size={18} />
          </div>
          <div>
            <span>Total Customers</span>
            {loading ? <SkeletonBlock style={{ width: 42, height: 20, marginTop: 8 }} /> : <strong>{totalCustomers}</strong>}
          </div>
        </div>

        <div className="adm-stat-card">
          <div className="adm-stat-icon">
            <UserCheck size={18} />
          </div>
          <div>
            <span>Active</span>
            {loading ? <SkeletonBlock style={{ width: 42, height: 20, marginTop: 8 }} /> : <strong>{activeCustomers}</strong>}
          </div>
        </div>

        <div className="adm-stat-card">
          <div className="adm-stat-icon">
            <UserX size={18} />
          </div>
          <div>
            <span>Inactive</span>
            {loading ? <SkeletonBlock style={{ width: 42, height: 20, marginTop: 8 }} /> : <strong>{inactiveCustomers}</strong>}
          </div>
        </div>

        <div className="adm-stat-card">
          <div className="adm-stat-icon">
            <ShoppingBag size={18} />
          </div>
          <div>
            <span>Total Orders</span>
            {loading ? <SkeletonBlock style={{ width: 42, height: 20, marginTop: 8 }} /> : <strong>{totalOrders}</strong>}
          </div>
        </div>

      </div>

      {/* Toolbar */}
      <div className="adm-toolbar">

        <div className="adm-search">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search name, email or phone"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </div>

        <AdminFilterDropdown
          className="adm-filter"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "All", label: "All Status" },
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ]}
        />

        <span className="adm-count">
          {loading ? <SkeletonBlock style={{ width: 92, height: 12, display: "inline-block" }} /> : `${sortedCustomers.length} customers`}
        </span>

      </div>

      {/* Customer List */}
      <div className="adm-list customers-list">

        <div className="adm-list-header customers-list-header">
          {SORT_COLUMNS.map((col) => (
            <span
              key={col.key}
              className="adm-sortable-header"
              onClick={() => handleSort(col.key)}
            >
              {col.label}
              <ArrowUpDown
                size={11}
                className={sortKey === col.key ? "sort-active" : ""}
              />
            </span>
          ))}
          <span></span>
        </div>

        {loading ? (
          Array.from({ length: 6 }, (_, index) => (
            <div className="adm-row customers-row" key={index} aria-hidden="true">
              {Array.from({ length: 7 }, (_, columnIndex) => (
                <SkeletonBlock key={columnIndex} style={{ width: ["72%", "78%", "66%", "70%", "35%", "46%", "58%"][columnIndex] }} />
              ))}
            </div>
          ))
        ) : error ? (
          <div className="adm-empty">{error}</div>
        ) : sortedCustomers.length === 0 && (
          <div className="adm-empty">
            {isStaff && !searchTerm.trim()
              ? "Search by customer name, email or phone number to view their account details."
              : "No customers found."}
          </div>
        )}

        {!loading && !error && sortedCustomers.map((customer) => (
          <div className="adm-row customers-row" key={customer.id}>

            <strong>{customer.name}</strong>

            <span className="adm-row-secondary">{customer.email}</span>

            <span className="adm-row-secondary">{customer.phone}</span>

            <span className="adm-row-secondary">{customer.createdDate}</span>

            <span>{customer.orders}</span>

            <span
              className={`adm-badge ${customer.status.toLowerCase()}`}
            >
              {customer.status}
            </span>

            <button
              className="adm-view-btn"
              onClick={() => openCustomer(customer)}
            >
              View
            </button>

          </div>
        ))}

      </div>

      {/* Customer Details Modal */}
      {selectedCustomer && (
        <div
          className="adm-modal-overlay"
          onClick={() => setSelectedCustomer(null)}
        >
          <div
            className="adm-modal"
            onClick={(event) => event.stopPropagation()}
          >

            <div className="adm-modal-header">
              <div>
                <span>CUSTOMER DETAILS</span>
                <h2>{selectedCustomer.name}</h2>
              </div>

              <button onClick={() => setSelectedCustomer(null)}>✕</button>
            </div>

            <div className="adm-info-grid">

              <div className="adm-info-item">
                <span>Email</span>
                <strong>{selectedCustomer.email}</strong>
              </div>

              <div className="adm-info-item">
                <span>Phone</span>
                <strong>{selectedCustomer.phone}</strong>
              </div>

              <div className="adm-info-item">
                <span>Account Created</span>
                <strong>{selectedCustomer.createdDate}</strong>
              </div>

              <div className="adm-info-item">
                <span>Number of Orders</span>
                <strong>{selectedCustomer.orders}</strong>
              </div>

              <div className="adm-info-item">
                <span>Account Status</span>
                <strong
                  className={`adm-badge ${selectedCustomer.status.toLowerCase()}`}
                >
                  {selectedCustomer.status}
                </strong>
              </div>

            </div>

            <p className="adm-note">
              🔒 Customer password is private and cannot be viewed by Admin.
            </p>
            {!isStaff && (
              <button className="adm-view-btn" onClick={requestStatusChange}>
                {selectedCustomer.isActive ? "Deactivate" : "Activate"} account
              </button>
            )}

          </div>
        </div>
      )}

      {/* Activate / Deactivate Confirmation */}
      {selectedCustomer && confirmingStatus && (
        <div
          className="customer-status-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeStatusConfirm();
          }}
        >
          <section
            className="customer-status-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="customer-status-title"
            aria-describedby="customer-status-description"
          >
            <div className="customer-status-icon">
              {selectedCustomer.isActive ? <UserX size={20} /> : <UserCheck size={20} />}
            </div>

            <h2 id="customer-status-title">
              {selectedCustomer.isActive ? "Deactivate account?" : "Activate account?"}
            </h2>

            <p id="customer-status-description">
              {selectedCustomer.isActive
                ? "You are about to deactivate this customer's account. You can activate it again at any time."
                : "You are about to activate this customer's account again."}
            </p>

            <div className="customer-status-details">
              <span>Customer</span>
              <strong>{selectedCustomer.name}</strong>
            </div>

            {selectedCustomer.email && (
              <div className="customer-status-details">
                <span>Email</span>
                <strong>{selectedCustomer.email}</strong>
              </div>
            )}

            {statusError && (
              <p className="customer-status-error" role="alert">{statusError}</p>
            )}

            <div className="customer-status-actions">
              <button type="button" onClick={closeStatusConfirm} disabled={updatingStatus}>
                Cancel
              </button>
              <button
                type="button"
                className="confirm"
                onClick={toggleCustomerStatus}
                disabled={updatingStatus}
              >
                {updatingStatus
                  ? "Updating…"
                  : selectedCustomer.isActive
                    ? "Deactivate account"
                    : "Activate account"}
              </button>
            </div>
          </section>
        </div>
      )}

    </div>
  );
}

export default Customers;
