import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Eye,
  Check,
  X,
  CalendarDays,
  CheckCircle,
  Clock,
  AlertTriangle,
  XCircle,
  Plus,
  RefreshCw,
  Download,
} from "lucide-react";
import "./Rentals.css";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/AuthContext";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";

function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString("en-IN")}`;
}

function getTodayString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isInvalidRentalDates(rental) {
  if (!rental?.startDate || !rental?.endDate) return false;
  const start = new Date(rental.startDate);
  const end = new Date(rental.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
  return end < start;
}

const STATUS_OPTIONS = [
  "All",
  "Pending",
  "Approved",
  "Active",
  "Returned",
  "Overdue",
  "Cancelled",
];

function formatDate(date) {
  if (!date) return "-";
  return new Date(date).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getCalendarDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function hasRentalStarted(rental, asOf = new Date()) {
  const startDate = getCalendarDate(rental.startDate);
  const currentDate = getCalendarDate(asOf);
  return Boolean(startDate && currentDate && currentDate >= startDate);
}

function getOverdueDays(rental, asOf = new Date()) {
  if (!["Active", "Overdue", "Returned"].includes(rental.status)) return 0;

  const dueDate = getCalendarDate(rental.endDate);
  const referenceDate = getCalendarDate(
    rental.status === "Returned" ? rental.updatedAt : asOf
  );
  if (!dueDate || !referenceDate) return 0;

  return Math.max(
    0,
    Math.floor((referenceDate.getTime() - dueDate.getTime()) / 86400000)
  );
}

function getDisplayStatus(rental, asOf = new Date()) {
  if (rental.status === "Active" && getOverdueDays(rental, asOf) > 0) {
    return "Overdue";
  }
  return rental.status;
}

function rentalDays(rental) {
  const start = new Date(rental.startDate);
  const end = new Date(rental.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  if (end < start) return 0;
  return Math.max(0, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
}

function Rentals() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [rentals, setRentals] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFilter, setDateFilter] = useState("All time");
  const [selectedRental, setSelectedRental] = useState(null);
  const [rejectingRental, setRejectingRental] = useState(null);
  const [returningRental, setReturningRental] = useState(null);
  const [returnNotes, setReturnNotes] = useState("");
  const [returnError, setReturnError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingRentalId, setUpdatingRentalId] = useState("");
  const [currentDate, setCurrentDate] = useState(() => new Date());

  // Create Rental Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    customerId: "",
    productId: "",
    startDate: getTodayString(),
    endDate: "",
    rentalFee: "",
    depositAmount: "",
    notes: "",
  });
  const [createFormErrors, setCreateFormErrors] = useState({});
  const [customersList, setCustomersList] = useState([]);
  const [productsList, setProductsList] = useState([]);
  const [loadingCreateData, setLoadingCreateData] = useState(false);
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [createModalError, setCreateModalError] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDate(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const loadRentals = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = isStaff
        ? await api.get("/staff/rentals/all")
        : await api.get("/admin/rentals");
      setRentals(response?.rentals || []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [isStaff]);

  useEffect(() => {
    const loadTimer = setTimeout(loadRentals, 0);
    return () => clearTimeout(loadTimer);
  }, [loadRentals]);

  const withinDateFilter = (dateStr) => {
    if (dateFilter === "All time") return true;

    const rentalDate = new Date(dateStr);
    const today = new Date();

    const start = new Date(today);

    if (dateFilter === "Today") {
      start.setHours(0, 0, 0, 0);
    } else if (dateFilter === "This week") {
      start.setDate(today.getDate() - 6);
    } else if (dateFilter === "This month") {
      start.setDate(1);
    }

    return rentalDate >= start && rentalDate <= today;
  };

  const filteredRentals = rentals.filter((rental) => {
    const query = searchTerm.toLowerCase();
    const displayStatus = getDisplayStatus(rental, currentDate);

    const matchesSearch =
      rental._id.toLowerCase().includes(query) ||
      rental.customerId?.name?.toLowerCase().includes(query) ||
      rental.customerId?.email?.toLowerCase().includes(query) ||
      rental.productId?.name?.toLowerCase().includes(query);

    const matchesStatus =
      statusFilter === "All" ||
      displayStatus === statusFilter;

    const matchesDate = withinDateFilter(rental.startDate);

    return matchesSearch && matchesStatus && matchesDate;
  });

  const sortedRentals = useMemo(() => {
    return [...filteredRentals].sort((a, b) => {
      return (
        new Date(b.startDate).getTime() -
        new Date(a.startDate).getTime()
      );
    });
  }, [filteredRentals]);

  const totalRentals = rentals.length;

  const activeRentals = rentals.filter(
    (rental) => ["Active", "Overdue"].includes(getDisplayStatus(rental, currentDate))
  ).length;

  const upcomingRentals = rentals.filter(
    (rental) => rental.status === "Approved" || rental.status === "Pending"
  ).length;

  const overdueRentals = rentals.filter(
    (rental) => getDisplayStatus(rental, currentDate) === "Overdue"
  ).length;

  const exportCSV = () => {
    const header = [
      "Rental ID",
      "Customer",
      "Product",
      "Start Date",
      "Expected Return Date",
      "Actual Return Date",
      "Days Overdue",
      "Days",
      "Rental Amount",
      "Rental Fee",
      "Deposit",
      "Status",
    ];

    const rows = sortedRentals.map((rental) => [
      rental._id,
      rental.customerId?.name || "",
      rental.productId?.name || "",
      formatDate(rental.startDate),
      formatDate(rental.endDate),
      rental.status === "Returned" ? formatDate(rental.updatedAt) : "",
      getOverdueDays(rental, currentDate),
      rentalDays(rental),
      rental.rentalFee,
      rental.depositAmount,
      getDisplayStatus(rental, currentDate),
    ]);

    const csvContent = [header, ...rows]
      .map((row) =>
        row.map((cell) => `"${cell}"`).join(",")
      )
      .join("\n");

    const blob = new Blob([csvContent], {
      type: "text/csv",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "rentals.csv";
    link.click();

    URL.revokeObjectURL(url);
  };

  const handleRefresh = () => {
    loadRentals();
  };

  const updateStatus = async (rental, status, inspectionNotes = "") => {
    setUpdatingRentalId(rental._id);
    setError("");
    try {
      const response = isStaff
        ? await api.patch(
            `/staff/rentals/${rental._id}/${status === "Active" ? "handover" : "return"}`,
            status === "Returned" ? { inspectionNotes } : {}
          )
        : await api.patch(`/admin/rentals/${rental._id}/status`, {
            status,
            ...(status === "Returned" ? { inspectionNotes } : {}),
          });
      const updatedRental = response?.rental;
      if (updatedRental) {
        setRentals((currentRentals) =>
          currentRentals.map((item) =>
            item._id === updatedRental._id ? updatedRental : item
          )
        );
        setSelectedRental(isStaff
          ? {
              ...updatedRental,
              customerId: rental.customerId,
              productId: rental.productId,
            }
          : updatedRental);
      }
      return true;
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      if (status === "Returned") setReturnError(message);
      return false;
    } finally {
      setUpdatingRentalId("");
    }
  };

  const handleReturnRental = async () => {
    if (!returningRental) return;
    const succeeded = await updateStatus(
      returningRental,
      "Returned",
      returnNotes.trim()
    );
    if (succeeded) {
      setReturningRental(null);
      setReturnNotes("");
      setReturnError("");
    }
  };

  const getRentalAction = (rental) => {
    if (!isStaff && rental.status === "Pending") {
      return {
        label: "Approve",
        status: "Approved",
      };
    }

    if (
      rental.status === "Approved" &&
      hasRentalStarted(rental, currentDate)
    ) {
      return {
        label: "Mark Handed Over",
        status: "Active",
      };
    }

    if (["Active", "Overdue"].includes(getDisplayStatus(rental, currentDate))) {
      return {
        label: "Mark Returned",
        status: "Returned",
      };
    }

    return null;
  };

  // eslint-disable-next-line no-unused-vars
  const handleOpenCreate = async () => {
    setCreateForm({
      customerId: "",
      productId: "",
      startDate: getTodayString(),
      endDate: "",
      rentalFee: "",
      depositAmount: "",
      notes: "",
    });
    setCreateFormErrors({});
    setCreateModalError("");
    setShowCreateModal(true);

    if (customersList.length === 0 || productsList.length === 0) {
      setLoadingCreateData(true);
      try {
        const [custRes, prodRes] = await Promise.all([
          api.get("/admin/customers").catch(() => []),
          api.get("/products").catch(() => []),
        ]);
        setCustomersList(Array.isArray(custRes) ? custRes : custRes?.customers || []);
        setProductsList(Array.isArray(prodRes) ? prodRes : prodRes?.products || []);
      } catch {
        // graceful fallback
      } finally {
        setLoadingCreateData(false);
      }
    }
  };

  const handleStartDateChange = (newStartDate) => {
    setCreateForm((prev) => {
      let nextEndDate = prev.endDate;
      if (nextEndDate && nextEndDate < newStartDate) {
        nextEndDate = "";
      }
      return { ...prev, startDate: newStartDate, endDate: nextEndDate };
    });
    setCreateFormErrors((prev) => ({
      ...prev,
      startDate: !newStartDate ? "Start date is required." : "",
      endDate:
        prev.endDate && prev.endDate < newStartDate
          ? "Due-back date was cleared because it was earlier than the new start date."
          : "",
    }));
  };

  const handleEndDateChange = (newEndDate) => {
    let err = "";
    if (!newEndDate) {
      err = "Due-back date is required.";
    } else if (createForm.startDate && newEndDate < createForm.startDate) {
      err = "Due-back date cannot be earlier than rental start date.";
    }
    setCreateForm((prev) => ({ ...prev, endDate: newEndDate }));
    setCreateFormErrors((prev) => ({ ...prev, endDate: err }));
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateModalError("");
    const errors = {};
    if (!createForm.customerId) errors.customerId = "Customer is required.";
    if (!createForm.productId) errors.productId = "Product is required.";
    if (!createForm.startDate) errors.startDate = "Start date is required.";
    if (!createForm.endDate) {
      errors.endDate = "Due-back date is required.";
    } else if (createForm.startDate && createForm.endDate < createForm.startDate) {
      errors.endDate = "Due-back date cannot be earlier than rental start date.";
    }
    if (createForm.rentalFee === "" || Number(createForm.rentalFee) < 0) {
      errors.rentalFee = "Enter a valid rental fee.";
    }
    setCreateFormErrors(errors);
    if (Object.values(errors).some(Boolean)) return;

    setSubmittingCreate(true);
    try {
      const res = await api.post("/admin/rentals", {
        customerId: createForm.customerId,
        productId: createForm.productId,
        startDate: createForm.startDate,
        endDate: createForm.endDate,
        rentalFee: Number(createForm.rentalFee),
        depositAmount: Number(createForm.depositAmount || 0),
        notes: createForm.notes,
      });
      if (res?.rental) {
        setRentals((prev) => [res.rental, ...prev]);
      } else {
        await loadRentals();
      }
      setShowCreateModal(false);
    } catch (err) {
      setCreateModalError(errorMessage(err));
    } finally {
      setSubmittingCreate(false);
    }
  };

  return (
    <div className="rentals-page">

      {/* Header */}
      <div className="rentals-header">
        <div>
          <h1>Rentals</h1>
          <p>
            Track rental bookings, payments and returns
          </p>
        </div>
      </div>

      {error && <div className="rental-error">{error}</div>}

      {/* Statistics */}
      <div className="rental-stats">

        <div className="rental-stat-card">
          <div className="rental-stat-icon">
            <CalendarDays size={18} />
          </div>

          <div>
            <span>Total Rentals</span>
            {isLoading ? <SkeletonBlock className="rental-stat-skeleton" /> : <strong>{totalRentals}</strong>}
          </div>
        </div>

        <div className="rental-stat-card">
          <div className="rental-stat-icon">
            <Clock size={18} />
          </div>

          <div>
            <span>Currently Rented</span>
            {isLoading ? <SkeletonBlock className="rental-stat-skeleton" /> : <strong>{activeRentals}</strong>}
          </div>
        </div>

        <div className="rental-stat-card">
          <div className="rental-stat-icon">
            <CalendarDays size={18} />
          </div>

          <div>
            <span>Upcoming</span>
            {isLoading ? <SkeletonBlock className="rental-stat-skeleton" /> : <strong>{upcomingRentals}</strong>}
          </div>
        </div>

        <div className="rental-stat-card">
          <div className="rental-stat-icon">
            <AlertTriangle size={18} />
          </div>

          <div>
            <span>Overdue</span>
            {isLoading ? <SkeletonBlock className="rental-stat-skeleton" /> : <strong>{overdueRentals}</strong>}
          </div>
        </div>

      </div>

      {/* Toolbar */}
      <div className="rentals-toolbar">

        <div className="rental-search">
          <Search size={15} />

          <input
            type="text"
            placeholder="Search rental, customer or product"
            value={searchTerm}
            onChange={(event) =>
              setSearchTerm(event.target.value)
            }
          />
        </div>

        <AdminFilterDropdown
          className="rental-filter"
          value={statusFilter}
          onChange={setStatusFilter}
          options={STATUS_OPTIONS.map((status) => ({
            value: status,
            label: status === "All" ? "All Status" : status,
          }))}
        />

        <AdminFilterDropdown
          className="rental-filter"
          value={dateFilter}
          onChange={setDateFilter}
          options={[
            { value: "All time", label: "All time" },
            { value: "Today", label: "Today" },
            { value: "This week", label: "This week" },
            { value: "This month", label: "This month" },
          ]}
        />

        <button
          type="button"
          className="toolbar-icon-btn"
          onClick={handleRefresh}
          title="Refresh rentals"
        >
          <RefreshCw size={13} />
          Refresh
        </button>

        <button
          type="button"
          className="toolbar-icon-btn"
          onClick={exportCSV}
          title="Export CSV"
        >
          <Download size={13} />
          Export
        </button>

        <span className="rental-count">
          {isLoading ? <SkeletonBlock className="rental-count-skeleton" /> : `${sortedRentals.length} rentals`}
        </span>

      </div>

      {/* Rental List */}
      <div className="rentals-list">

        <div className="rentals-list-header">
          <span>Rental</span>
          <span>Customer</span>
          <span>Product</span>
          <span>Starts</span>
          <span>Due back</span>
          <span>Rental fee</span>
          <span>Deposit</span>
          <span>Status</span>
          <span>Actions</span>
        </div>

        {isLoading &&
          Array.from({ length: 5 }).map((_, index) => (
            <div
              className="rental-row rental-loading-row"
              key={index}
              aria-hidden="true"
            >
              {Array.from({ length: 9 }, (_, columnIndex) => (
                <SkeletonBlock
                  className="rental-cell-skeleton"
                  key={columnIndex}
                  style={{ width: ["72%", "80%", "68%", "75%", "62%", "65%", "54%", "65%", "78%"][columnIndex] }}
                />
              ))}
            </div>
          ))}

        {!isLoading &&
          sortedRentals.map((rental) => (
            <div
              className="rental-row"
              key={rental._id}
            >

              <div className="rental-id">
                #{String(rental._id).slice(-6)}

                {isInvalidRentalDates(rental) ? (
                  <span className="rental-date-error-pill" title="Return date is earlier than start date">
                    Invalid dates
                  </span>
                ) : (
                  <span>
                    {rentalDays(rental)} rental days
                  </span>
                )}
              </div>

              <div>
                <strong>{rental.customerId?.name || "Unknown customer"}</strong>
              </div>

              <div>
                <strong>{rental.productId?.name || "Unknown product"}</strong>
              </div>

              <div className="rental-date">
                <strong>{formatDate(rental.startDate)}</strong>
              </div>

              <div className="rental-date">
                <strong>
                  {rental.status === "Returned"
                    ? formatDate(rental.updatedAt)
                    : formatDate(rental.endDate)}
                </strong>
                {isInvalidRentalDates(rental) ? (
                  <span className="rental-date-error-badge" title="Due-back date is earlier than start date">
                    <AlertTriangle size={11} /> Due before start
                  </span>
                ) : getDisplayStatus(rental, currentDate) === "Overdue" ? (
                  <span className="rental-overdue-days">
                    {getOverdueDays(rental, currentDate)} day(s) overdue
                  </span>
                ) : null}
              </div>

              <div className="rental-payment">
                {formatCurrency(rental.rentalFee)}
              </div>

              <div className="rental-payment">
                {formatCurrency(rental.depositAmount)}
              </div>

              <div>
                <span
                  className={`rental-status ${getDisplayStatus(rental, currentDate).toLowerCase()}`}
                >
                  {getDisplayStatus(rental, currentDate)}
                </span>
              </div>

              <div className="rental-actions">
                <button
                  className="rental-view-btn"
                  onClick={() => setSelectedRental(rental)}
                >
                  <Eye size={14} />
                  View
                </button>
                {rental.status === "Pending" && !isStaff ? (
                  <div className="rental-approval-actions" aria-label={`Rental request actions for ${rental.customerId?.name || "customer"}`}>
                    <button
                      type="button"
                      className="rental-review-action approve"
                      disabled={updatingRentalId === rental._id}
                      onClick={() =>
                        updateStatus(rental, "Approved")
                      }
                      title="Approve rental request"
                      aria-label="Approve rental request"
                    >
                      <Check size={14} strokeWidth={2.6} />
                    </button>
                    <button
                      type="button"
                      className="rental-review-action reject"
                      disabled={updatingRentalId === rental._id}
                      onClick={() => setRejectingRental(rental)}
                      title="Reject rental request"
                      aria-label="Reject rental request"
                    >
                      <X size={14} strokeWidth={2.6} />
                    </button>
                  </div>
                ) : getRentalAction(rental) ? (
                  <button
                    className="rental-action-btn"
                    disabled={updatingRentalId === rental._id}
                    onClick={() => {
                      const action = getRentalAction(rental);
                      if (action?.status === "Returned") {
                        setReturnNotes("");
                        setReturnError("");
                        setReturningRental(rental);
                      } else {
                        updateStatus(rental, action.status);
                      }
                    }}
                  >
                    <CheckCircle size={13} />
                    {updatingRentalId === rental._id
                      ? "Saving..."
                      : getRentalAction(rental).label === "Mark Handed Over"
                        ? "Handover"
                        : getRentalAction(rental).label === "Mark Returned"
                          ? "Return"
                          : getRentalAction(rental).label}
                  </button>
                ) : rental.status === "Approved" ? (
                  <span className="rental-action-note">
                    Starts {formatDate(rental.startDate)}
                  </span>
                ) : null}
              </div>

            </div>
          ))}

        {!isLoading &&
          sortedRentals.length === 0 && (
            <div className="rental-empty">
              No rentals found.
            </div>
          )}

      </div>

      {/* Details Modal */}
      {selectedRental && (
        <div
          className="rental-modal-overlay"
          onClick={() =>
            setSelectedRental(null)
          }
        >

          <div
            className="rental-modal"
            onClick={(event) =>
              event.stopPropagation()
            }
          >

            {/* Modal Header */}
            <div className="rental-modal-header">

              <div>
                <span>RENTAL DETAILS</span>
                <h2>{selectedRental._id}</h2>
              </div>

              <button
                onClick={() =>
                  setSelectedRental(null)
                }
              >
                <X size={18} />
              </button>

            </div>

            {/* Invalid Date Banner */}
            {isInvalidRentalDates(selectedRental) && (
              <div className="modal-date-error">
                <AlertTriangle size={16} />
                <div>
                  <strong>Invalid Date Sequence Detected</strong>
                  <p>
                    The due-back date ({formatDate(selectedRental.endDate)}) is earlier than the rental start date ({formatDate(selectedRental.startDate)}). This record contains invalid dates.
                  </p>
                </div>
              </div>
            )}

            {/* Status Banner */}
            {getDisplayStatus(selectedRental, currentDate) === "Overdue" && (
              <div className="modal-warning">
                <AlertTriangle size={15} />
                This rental is overdue by {getOverdueDays(selectedRental, currentDate)} day(s).
              </div>
            )}

            {/* Customer + Product */}
            <div className="rental-people">

              <div className="rental-person-card">
                <span className="person-label">
                  CUSTOMER
                </span>

                <strong>
                  {selectedRental.customerId?.name || "Unknown customer"}
                </strong>

                <p>
                  {selectedRental.customerId?.phone || "-"}
                </p>

                <p>
                  {selectedRental.customerId?.email || "-"}
                </p>
              </div>

              <div className="rental-arrow">
                →
              </div>

              <div className="rental-person-card">
                <span className="person-label">
                  RENTAL PRODUCT
                </span>

                <strong>
                  {selectedRental.productId?.name || "Unknown product"}
                </strong>

                <p>
                  Product price: {formatCurrency(selectedRental.productId?.price)}
                </p>

                <p>
                  {formatCurrency(
                    selectedRental.rentalFee
                  )}{" "}
                  total
                </p>
              </div>

            </div>

            {/* Rental Information */}
            <div className="rental-info-card">

              <div className="info-item">
                <span>Rental Start</span>
                <strong>
                  {formatDate(selectedRental.startDate)}
                </strong>
              </div>
            <div className="info-item">
              <span>Booked On</span>
                <strong> 
                  {formatDate(selectedRental.createdAt)}
                </strong>
              </div>

              <div className="info-item">
                <span>Expected Return</span>
                <strong>
                  {formatDate(selectedRental.endDate)}
                </strong>
              </div>

              <div className="info-item">
                <span>Rental Days</span>
                <strong>
                  {rentalDays(selectedRental)} days
                </strong>
              </div>

              <div className="info-item">
                <span>Rental Amount</span>
                <strong>
                  {formatCurrency(
                    selectedRental.rentalFee
                  )}
                </strong>
              </div>

              <div className="info-item">
                <span>Deposit</span>
                <strong>
                  {formatCurrency(
                    selectedRental.depositAmount
                  )}
                </strong>
              </div>

              <div className="info-item">
                <span>Balance</span>
                <strong>
                  {formatCurrency(
                    Math.max(
                      0,
                      Number(selectedRental.rentalFee || 0) -
                        Number(selectedRental.depositAmount || 0)
                    )
                  )}
                </strong>
              </div>

              <div className="info-item">
                <span>Status</span>

                <strong
                  className={`modal-rental-status ${getDisplayStatus(selectedRental, currentDate).toLowerCase()}`}
                >
                  {getDisplayStatus(selectedRental, currentDate)}
                </strong>
              </div>

              <div className="info-item">
                <span>Actual Return</span>
                <strong>
                  {selectedRental.status === "Returned"
                    ? formatDate(selectedRental.updatedAt)
                    : "Not returned"}
                </strong>
              </div>

            </div>

            {/* Overdue Calculation & Charges Section */}
            {getDisplayStatus(selectedRental, currentDate) === "Overdue" && (
              <div className="rental-overdue-breakdown">
                <div className="overdue-breakdown-title">
                  <AlertTriangle size={15} />
                  <span>Overdue Calculation & Financial Details</span>
                </div>
                <div className="overdue-breakdown-grid">
                  <div>
                    <span className="breakdown-label">Overdue Duration</span>
                    <strong className="breakdown-value text-danger">
                      {getOverdueDays(selectedRental, currentDate)} day(s) overdue
                    </strong>
                  </div>
                  <div>
                    <span className="breakdown-label">Original Rental Fee</span>
                    <strong className="breakdown-value">
                      {formatCurrency(selectedRental.rentalFee)}
                    </strong>
                  </div>
                  <div>
                    <span className="breakdown-label">Security Deposit Paid</span>
                    <strong className="breakdown-value">
                      {formatCurrency(selectedRental.depositAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="breakdown-label">Standard Balance Due</span>
                    <strong className="breakdown-value">
                      {formatCurrency(
                        Math.max(
                          0,
                          Number(selectedRental.rentalFee || 0) -
                            Number(selectedRental.depositAmount || 0)
                        )
                      )}
                    </strong>
                  </div>
                </div>
                <div className="overdue-policy-note">
                  <Clock size={13} />
                  <span>
                    <strong>Overdue Charges Note:</strong> Automated overdue penalty rates are not configured in backend API models (rental schema tracks only standard rentalFee and depositAmount). Overdue penalty calculation requires backend policy specification; arbitrary fees are omitted to prevent double-charging.
                  </span>
                </div>
              </div>
            )}

            {/* Return Information */}
            <div className="return-section">

              <div className="section-title">
                <CheckCircle size={15} />
                Return Information
              </div>

              {selectedRental.status === "Returned" ? (
                <div className="return-grid">

                  <div className="info-item">
                    <span>Actual Return Date</span>
                    <strong>
                      {formatDate(selectedRental.updatedAt)}
                    </strong>
                  </div>

                  <div className="info-item">
                    <span>Days Overdue</span>
                    <strong>
                      {getOverdueDays(selectedRental, currentDate)}
                    </strong>
                  </div>

                  <div className="return-notes">
                    <span>Return Notes</span>

                    <p>
                      {selectedRental.notes ||
                        "No notes added."}
                    </p>
                  </div>

                </div>
              ) : (
                <div className="not-returned">
                  <Clock size={15} />

                  <span>
                    This item has not been returned yet.
                  </span>
                </div>
              )}

            </div>

            {/* Modal Actions for Pending Rentals */}
            {selectedRental.status === "Pending" && !isStaff && (
              <div className="rental-modal-footer">
                <button
                  type="button"
                  className="modal-footer-approve-btn"
                  disabled={updatingRentalId === selectedRental._id}
                  onClick={async () => {
                    await updateStatus(selectedRental, "Approved");
                  }}
                >
                  <CheckCircle size={15} />
                  {updatingRentalId === selectedRental._id ? "Approving..." : "Approve Rental Request"}
                </button>
                <button
                  type="button"
                  className="modal-footer-reject-btn"
                  disabled={updatingRentalId === selectedRental._id}
                  onClick={() => setRejectingRental(selectedRental)}
                >
                  <XCircle size={15} />
                  Reject Rental Request
                </button>
              </div>
            )}

          </div>

        </div>
      )}

      {/* Return inspection notes */}
      {returningRental && (
        <div
          className="rental-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !updatingRentalId) {
              setReturningRental(null);
              setReturnNotes("");
              setReturnError("");
            }
          }}
        >
          <section
            className="rental-confirm-modal rental-return-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rental-return-title"
          >
            <div className="rental-confirm-icon return">
              <CheckCircle size={22} />
            </div>
            <h2 id="rental-return-title">Inspect Returned Rental</h2>
            <p>
              Record any damage, missing items, or confirm the rental was returned in good condition.
            </p>
            {returnError && <div className="rental-error" role="alert">{returnError}</div>}
            <div className="rental-confirm-details">
              <div>
                <span>Customer</span>
                <strong>{returningRental.customerId?.name || "Unknown customer"}</strong>
              </div>
              <div>
                <span>Product</span>
                <strong>{returningRental.productId?.name || "Unknown product"}</strong>
              </div>
              <div>
                <span>Rental</span>
                <strong>#{String(returningRental._id).slice(-6)}</strong>
              </div>
              {getDisplayStatus(returningRental, currentDate) === "Overdue" && (
                <div className="return-overdue-detail">
                  <span>Return status</span>
                  <strong>
                    Overdue by {getOverdueDays(returningRental, currentDate)} {getOverdueDays(returningRental, currentDate) === 1 ? "day" : "days"}
                  </strong>
                </div>
              )}
            </div>
            <label className="return-inspection-field" htmlFor="rental-return-notes">
              Return condition and notes <span>(optional)</span>
              <textarea
                id="rental-return-notes"
                value={returnNotes}
                onChange={(event) => setReturnNotes(event.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="e.g. Returned without damage, clasp damaged, or one item missing"
              />
            </label>
            <div className="rental-confirm-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setReturningRental(null);
                  setReturnNotes("");
                  setReturnError("");
                }}
                disabled={Boolean(updatingRentalId)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rental-confirm-return-btn"
                onClick={handleReturnRental}
                disabled={Boolean(updatingRentalId)}
              >
                {updatingRentalId ? "Saving return..." : "Confirm Return"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Rejection Confirmation Modal */}
      {rejectingRental && (
        <div
          className="rental-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !updatingRentalId) {
              setRejectingRental(null);
            }
          }}
        >
          <section
            className="rental-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="rental-reject-title"
          >
            <div className="rental-confirm-icon danger">
              <XCircle size={24} />
            </div>
            <h2 id="rental-reject-title">Reject Rental Request?</h2>
            <p>
              Are you sure you want to reject rental #{String(rejectingRental._id).slice(-6)}? This will mark the booking as Cancelled.
            </p>
            <div className="rental-confirm-details">
              <div>
                <span>Customer</span>
                <strong>{rejectingRental.customerId?.name || "Unknown customer"}</strong>
              </div>
              <div>
                <span>Product</span>
                <strong>{rejectingRental.productId?.name || "Unknown product"}</strong>
              </div>
              <div>
                <span>Dates</span>
                <strong>
                  {formatDate(rejectingRental.startDate)} – {formatDate(rejectingRental.endDate)}
                </strong>
              </div>
            </div>
            <div className="rental-confirm-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setRejectingRental(null)}
                disabled={Boolean(updatingRentalId)}
              >
                Keep Request
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={Boolean(updatingRentalId)}
                onClick={async () => {
                  await updateStatus(rejectingRental, "Cancelled");
                  setRejectingRental(null);
                }}
              >
                {updatingRentalId ? "Rejecting..." : "Confirm Rejection"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Create Rental Modal */}
      {showCreateModal && (
        <div
          className="rental-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submittingCreate) {
              setShowCreateModal(false);
            }
          }}
        >
          <section
            className="rental-create-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rental-create-title"
          >
            <div className="rental-modal-header">
              <div>
                <span>NEW BOOKING</span>
                <h2 id="rental-create-title">Create Rental Record</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                disabled={submittingCreate}
              >
                <X size={18} />
              </button>
            </div>

            {createModalError && (
              <div className="rental-error" role="alert">
                {createModalError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="rental-create-form" noValidate>
              <div className="form-row-2">
                <div className="rental-form-field">
                  <label htmlFor="create-rental-customer">Customer</label>
                  {loadingCreateData ? (
                    <SkeletonBlock height="38px" />
                  ) : (
                    <select
                      id="create-rental-customer"
                      value={createForm.customerId}
                      onChange={(e) => {
                        setCreateForm((prev) => ({ ...prev, customerId: e.target.value }));
                        setCreateFormErrors((prev) => ({ ...prev, customerId: "" }));
                      }}
                      className={createFormErrors.customerId ? "input-error" : ""}
                    >
                      <option value="">Select a customer</option>
                      {customersList.map((c) => (
                        <option key={c._id || c.id} value={c._id || c.id}>
                          {c.name} ({c.email || c.phone || "No contact"})
                        </option>
                      ))}
                    </select>
                  )}
                  {createFormErrors.customerId && (
                    <small className="field-error">{createFormErrors.customerId}</small>
                  )}
                </div>

                <div className="rental-form-field">
                  <label htmlFor="create-rental-product">Rental Product</label>
                  {loadingCreateData ? (
                    <SkeletonBlock height="38px" />
                  ) : (
                    <select
                      id="create-rental-product"
                      value={createForm.productId}
                      onChange={(e) => {
                        setCreateForm((prev) => ({ ...prev, productId: e.target.value }));
                        setCreateFormErrors((prev) => ({ ...prev, productId: "" }));
                      }}
                      className={createFormErrors.productId ? "input-error" : ""}
                    >
                      <option value="">Select a product</option>
                      {productsList.map((p) => (
                        <option key={p._id || p.id} value={p._id || p.id}>
                          {p.name} {p.price ? `(₹${p.price})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  {createFormErrors.productId && (
                    <small className="field-error">{createFormErrors.productId}</small>
                  )}
                </div>
              </div>

              <div className="form-row-2">
                <div className="rental-form-field">
                  <label htmlFor="create-rental-start">Rental Start Date</label>
                  <input
                    id="create-rental-start"
                    type="date"
                    min={getTodayString()}
                    value={createForm.startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className={createFormErrors.startDate ? "input-error" : ""}
                  />
                  {createFormErrors.startDate && (
                    <small className="field-error">{createFormErrors.startDate}</small>
                  )}
                </div>

                <div className="rental-form-field">
                  <label htmlFor="create-rental-end">Due-Back Date (Return)</label>
                  <input
                    id="create-rental-end"
                    type="date"
                    min={createForm.startDate || getTodayString()}
                    value={createForm.endDate}
                    onChange={(e) => handleEndDateChange(e.target.value)}
                    className={createFormErrors.endDate ? "input-error" : ""}
                  />
                  {createFormErrors.endDate && (
                    <small className="field-error">{createFormErrors.endDate}</small>
                  )}
                </div>
              </div>

              <div className="form-row-2">
                <div className="rental-form-field">
                  <label htmlFor="create-rental-fee">Rental Fee (₹)</label>
                  <input
                    id="create-rental-fee"
                    type="number"
                    min="0"
                    placeholder="e.g. 1500"
                    value={createForm.rentalFee}
                    onChange={(e) => {
                      setCreateForm((prev) => ({ ...prev, rentalFee: e.target.value }));
                      setCreateFormErrors((prev) => ({ ...prev, rentalFee: "" }));
                    }}
                    className={createFormErrors.rentalFee ? "input-error" : ""}
                  />
                  {createFormErrors.rentalFee && (
                    <small className="field-error">{createFormErrors.rentalFee}</small>
                  )}
                </div>

                <div className="rental-form-field">
                  <label htmlFor="create-rental-deposit">Security Deposit (₹)</label>
                  <input
                    id="create-rental-deposit"
                    type="number"
                    min="0"
                    placeholder="e.g. 500"
                    value={createForm.depositAmount}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, depositAmount: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="rental-form-field">
                <label htmlFor="create-rental-notes">Notes / Requirements (Optional)</label>
                <textarea
                  id="create-rental-notes"
                  rows="2"
                  placeholder="Additional rental notes or customer requirements"
                  value={createForm.notes}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />
              </div>

              <div className="rental-create-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setShowCreateModal(false)}
                  disabled={submittingCreate}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submittingCreate || loadingCreateData}
                >
                  <Plus size={15} />
                  {submittingCreate ? "Creating..." : "Create Rental"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

    </div>
  );
}

export default Rentals;
