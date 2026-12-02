import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../lib/AuthContext";
import AdminFilterDropdown from "../../Components/admin/AdminFilterDropdown";
import {
  Search,
  Eye,
  X,
  Users,
  CheckCircle,
  Clock,
  Gift,
  Trophy,
  AlertTriangle,
  ArrowUpDown,
} from "lucide-react";
import "./Referrals.css";
import { api, errorMessage } from "../../lib/api";
import { SkeletonBlock } from "../../Components/admin/AdminSkeleton";

const SORT_COLUMNS = [
  { key: "id", label: "Referral" },
  { key: "referrer", label: "Referrer" },
  { key: "referredUser", label: "Referred User" },
  { key: "date", label: "Date" },
  { key: "reward", label: "Reward" },
  { key: "status", label: "Status" },
];

function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString("en-IN")}`;
}

function formatPoints(points) {
  return `${Number(points || 0).toLocaleString("en-IN")} pts`;
}

function formatDate(date) {
  if (!date) return "-";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// Works whether the API populated the user (object with _id) or sent a bare id.
function idOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value._id || "";
}

function mapReferral(referral) {
  const createdTime = referral.createdAt
    ? new Date(referral.createdAt).getTime()
    : NaN;

  return {
    id: referral._id,
    code: referral.referralCode || "",
    referrerUserId: idOf(referral.referrerId),
    referredUserId: idOf(referral.referredId),
    referrer: referral.referrerId?.name || "Unknown referrer",
    // Emails are kept empty (not "-") when missing so flag logic can ignore them.
    // The UI shows "-" at render time.
    referrerEmail: referral.referrerId?.email || "",
    referredUser: referral.referredId?.name || "Unknown customer",
    referredEmail: referral.referredId?.email || "",
    // Raw timestamp is used for sorting and date filtering; `date` is display-only.
    createdTime: Number.isNaN(createdTime) ? 0 : createdTime,
    date: formatDate(referral.createdAt),
    orderId: referral.firstOrderId?._id || referral.firstOrderId || null,
    orderAmount: referral.firstOrderId?.totalAmount ?? null,
    reward: referral.referrerRewardPoints || 0,
    status: referral.status || "Pending",
    note: referral.note || "",
  };
}

// Key that identifies "the same referred person" across referrals.
// Prefers the user id; falls back to a lower-cased email; empty if neither exists.
function referredKey(referral) {
  return (
    referral.referredUserId ||
    (referral.referredEmail ? referral.referredEmail.toLowerCase() : "")
  );
}

// Flags a referral as risky:
//  - self-referral: same user id, or the same (non-empty) email on both sides
//  - duplicate referred user: the same person appears under more than one referral
// Missing ids/emails never produce a flag.
function getFlags(referral, duplicateCounts) {
  const flags = [];

  const sameUser =
    referral.referrerUserId &&
    referral.referrerUserId === referral.referredUserId;

  const sameEmail =
    referral.referrerEmail &&
    referral.referredEmail &&
    referral.referrerEmail.toLowerCase() === referral.referredEmail.toLowerCase();

  if (sameUser || sameEmail) {
    flags.push("Self-referral");
  }

  const key = referredKey(referral);
  if (key && (duplicateCounts.get(key) || 0) > 1) {
    flags.push("Duplicate referred user");
  }

  return flags;
}

function getSortValue(referral, key) {
  if (key === "date") return referral.createdTime;
  const value = referral[key];
  return typeof value === "string" ? value.toLowerCase() : value;
}

function Referrals() {
  const { user } = useAuth();
  const isStaff = user?.role?.toLowerCase() === "staff";
  const [referrals, setReferrals] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFilter, setDateFilter] = useState("All time");
  const [selectedReferral, setSelectedReferral] = useState(null);
  const [view, setView] = useState("list"); // "list" | "leaderboard"
  const [sortKey, setSortKey] = useState("date");
  const [sortDir, setSortDir] = useState("desc");
  const [isLoading, setIsLoading] = useState(true);
  const [noteDraft, setNoteDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [error, setError] = useState("");

  const fetchReferrals = useCallback(async () => {
    const response = await api.get(isStaff ? "/staff/referrals" : "/admin/referrals");
    return (response?.referrals || []).map(mapReferral);
  }, [isStaff]);

  const loadReferrals = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      setReferrals(await fetchReferrals());
    } catch (err) {
      setError(
        isStaff && err.status === 403
          ? "Your Staff account does not have permission to access the referrals endpoint."
          : errorMessage(err)
      );
    } finally {
      setIsLoading(false);
    }
  }, [fetchReferrals, isStaff]);

  useEffect(() => {
    const loadTimer = setTimeout(loadReferrals, 0);
    return () => clearTimeout(loadTimer);
  }, [loadReferrals]);

  // How many referrals each referred person appears in (for the duplicate flag).
  const duplicateCounts = useMemo(() => {
    const counts = new Map();
    referrals.forEach((referral) => {
      const key = referredKey(referral);
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [referrals]);

  const withinDateFilter = (time) => {
    if (dateFilter === "All time") return true;
    if (!time) return false;

    const start = new Date();
    start.setHours(0, 0, 0, 0);

    if (dateFilter === "This week") {
      start.setDate(start.getDate() - 6);
    } else if (dateFilter === "This month") {
      start.setDate(1);
    }

    return time >= start.getTime();
  };

  const filteredReferrals = referrals.filter((referral) => {
    const query = searchTerm.toLowerCase();

    const matchesSearch =
      referral.id.toLowerCase().includes(query) ||
      referral.referrer.toLowerCase().includes(query) ||
      referral.referredUser.toLowerCase().includes(query) ||
      referral.code.toLowerCase().includes(query);

    const matchesStatus =
      statusFilter === "All" || referral.status === statusFilter;

    const matchesDate = withinDateFilter(referral.createdTime);

    return matchesSearch && matchesStatus && matchesDate;
  });

  const sortedReferrals = useMemo(() => {
    return [...filteredReferrals].sort((a, b) => {
      const valueA = getSortValue(a, sortKey);
      const valueB = getSortValue(b, sortKey);

      if (valueA < valueB) return sortDir === "asc" ? -1 : 1;
      if (valueA > valueB) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    // filteredReferrals is derived from the values below, so they cover it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referrals, searchTerm, statusFilter, dateFilter, sortKey, sortDir]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const totalReferrals = referrals.length;

  const completedReferrals = referrals.filter(
    (referral) => referral.status === "Completed"
  ).length;

  const pendingReferrals = referrals.filter(
    (referral) => referral.status === "Pending"
  ).length;

  const totalRewards = referrals
    .filter((referral) => referral.status === "Completed")
    .reduce((total, referral) => total + referral.reward, 0);

  // Grouped by referrer user id (falling back to email, then name), so two
  // different people who share a name are never merged.
  const leaderboard = useMemo(() => {
    const grouped = {};

    referrals.forEach((referral) => {
      const key =
        referral.referrerUserId ||
        referral.referrerEmail.toLowerCase() ||
        referral.referrer;

      if (!grouped[key]) {
        grouped[key] = {
          key,
          referrer: referral.referrer,
          totalReferrals: 0,
          completed: 0,
          totalReward: 0,
        };
      }

      grouped[key].totalReferrals += 1;

      if (referral.status === "Completed") {
        grouped[key].completed += 1;
        grouped[key].totalReward += referral.reward;
      }
    });

    return Object.values(grouped)
      .sort((a, b) => b.totalReward - a.totalReward || b.completed - a.completed)
      .slice(0, 5);
  }, [referrals]);

  const openReferral = (referral) => {
    setSelectedReferral(referral);
    setNoteDraft(referral.note || "");
    setModalError("");
  };

  const closeReferral = () => {
    setSelectedReferral(null);
    setModalError("");
  };

  // Saves the status + note on the server, then reloads the list so the
  // reward points, stats and leaderboard all reflect what the server decided.
  const updateReferralStatus = async (status) => {
    if (!selectedReferral || saving) return;

    const referralId = selectedReferral.id;
    setSaving(true);
    setModalError("");

    try {
      await api.patch(`/admin/referrals/${referralId}/status`, {
        status,
        note: noteDraft,
      });
    } catch (err) {
      setModalError(errorMessage(err) || "Failed to update referral status");
      setSaving(false);
      return;
    }

    try {
      const fresh = await fetchReferrals();
      setReferrals(fresh);
      setSelectedReferral(fresh.find((referral) => referral.id === referralId) || null);
    } catch {
      // The change is saved; only the refresh failed. Update locally for now.
      const updated = { ...selectedReferral, status, note: noteDraft };
      setReferrals((current) =>
        current.map((referral) => (referral.id === referralId ? updated : referral))
      );
      setSelectedReferral(updated);
    } finally {
      setSaving(false);
    }
  };

  const selectedFlags = selectedReferral
    ? getFlags(selectedReferral, duplicateCounts)
    : [];

  return (
    <div className={`referrals-page${isStaff ? " staff-view" : ""}`}>

      {/* Header */}
      <div className="referrals-header">
        <h1>Referrals</h1>
        <p>Track customer referrals and referral rewards</p>
      </div>

      {error && <div className="referral-error" role="alert">{error}</div>}

      {/* Statistics */}
      <div className="referral-stats">

        <div className="referral-stat-card">
          <div className="referral-stat-icon">
            <Users size={18} />
          </div>
          <div>
            <span>Total Referrals</span>
            {isLoading ? <SkeletonBlock className="referral-stat-skeleton" /> : <strong>{totalReferrals}</strong>}
          </div>
        </div>

        <div className="referral-stat-card">
          <div className="referral-stat-icon">
            <CheckCircle size={18} />
          </div>
          <div>
            <span>Completed</span>
            {isLoading ? <SkeletonBlock className="referral-stat-skeleton" /> : <strong>{completedReferrals}</strong>}
          </div>
        </div>

        <div className="referral-stat-card">
          <div className="referral-stat-icon">
            <Clock size={18} />
          </div>
          <div>
            <span>Pending</span>
            {isLoading ? <SkeletonBlock className="referral-stat-skeleton" /> : <strong>{pendingReferrals}</strong>}
          </div>
        </div>

        <div className="referral-stat-card">
          <div className="referral-stat-icon">
            <Gift size={18} />
          </div>
          <div>
            <span>Reward Points Given</span>
            {isLoading ? <SkeletonBlock className="referral-reward-skeleton" /> : <strong>{formatPoints(totalRewards)}</strong>}
          </div>
        </div>

      </div>

      {/* View Tabs */}
      <div className="view-tabs">
        <button
          className={`view-tab ${view === "list" ? "active" : ""}`}
          onClick={() => setView("list")}
        >
          List
        </button>
        <button
          className={`view-tab ${view === "leaderboard" ? "active" : ""}`}
          onClick={() => setView("leaderboard")}
        >
          <Trophy size={14} />
          Leaderboard
        </button>
      </div>

      {view === "leaderboard" && (
        <div className="leaderboard-list">
          {isLoading && Array.from({ length: 5 }, (_, index) => (
            <div className="leaderboard-item" key={`leaderboard-skeleton-${index}`} aria-hidden="true">
              <SkeletonBlock className="referral-rank-skeleton" />
              <div className="leaderboard-info">
                <SkeletonBlock className="referral-leader-skeleton" />
                <SkeletonBlock className="referral-leader-detail-skeleton" />
              </div>
              <SkeletonBlock className="referral-leader-reward-skeleton" />
            </div>
          ))}
          {!isLoading && leaderboard.map((entry, index) => (
            <div className="leaderboard-item" key={entry.key}>
              <div className={`leaderboard-rank rank-${index + 1}`}>
                {index + 1}
              </div>

              <div className="leaderboard-info">
                <strong>{entry.referrer}</strong>
                <span>
                  {entry.completed} completed of {entry.totalReferrals} total
                </span>
              </div>

              <div className="leaderboard-reward">
                {formatPoints(entry.totalReward)}
              </div>
            </div>
          ))}

          {!isLoading && !error && leaderboard.length === 0 && (
            <div className="referral-empty">No referrers yet.</div>
          )}
        </div>
      )}

      {view === "list" && (
        <>
          {/* Toolbar */}
          <div className="referrals-toolbar">

            <div className="referral-search">
              <Search size={15} />
              <input
                type="text"
                placeholder="Search referral, code, referrer or customer"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </div>

            <AdminFilterDropdown
              className="referral-filter"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "All", label: "All Status" },
                { value: "Pending", label: "Pending" },
                { value: "Completed", label: "Completed" },
              ]}
            />

            <AdminFilterDropdown
              className="referral-filter"
              value={dateFilter}
              onChange={setDateFilter}
              options={[
                { value: "All time", label: "All time" },
                { value: "Today", label: "Today" },
                { value: "This week", label: "This week" },
                { value: "This month", label: "This month" },
              ]}
            />

          </div>

          {/* Referral List */}
          <div className="referrals-list">

            <div className="referrals-list-header">
              {SORT_COLUMNS.map((col) => (
                <span
                  key={col.key}
                  className="sortable-header"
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

            {isLoading &&
              Array.from({ length: 5 }).map((_, i) => (
                <div className="referral-row referral-loading-row" key={i} aria-hidden="true">
                  <SkeletonBlock className="referral-cell-skeleton referral-id-skeleton" />
                  <SkeletonBlock className="referral-cell-skeleton" />
                  <SkeletonBlock className="referral-cell-skeleton" />
                  <SkeletonBlock className="referral-cell-skeleton referral-date-skeleton" />
                  <SkeletonBlock className="referral-cell-skeleton referral-cell-reward-skeleton" />
                  <SkeletonBlock className="referral-cell-skeleton referral-action-skeleton" />
                </div>
              ))}

            {!isLoading && !error &&
              sortedReferrals.map((referral) => {
                const flags = getFlags(referral, duplicateCounts);

                return (
                  <div className="referral-row" key={referral.id}>

                    <div className="referral-id">
                      {referral.id}
                      <span className="referral-code">{referral.code}</span>
                    </div>

                    <div>
                      <strong>{referral.referrer}</strong>
                      <span>{referral.referrerEmail || "-"}</span>
                    </div>

                    <div>
                      <strong>{referral.referredUser}</strong>
                      <span>{referral.referredEmail || "-"}</span>
                      {flags.length > 0 && (
                        <span className="flag-badge" title={flags.join(", ")}>
                          <AlertTriangle size={11} />
                          {flags[0]}
                        </span>
                      )}
                    </div>

                    <div className="referral-date">{referral.date}</div>

                    <div className="referral-reward">
                      {formatPoints(referral.reward)}
                    </div>

                    <div>
                      <span
                        className={`referral-status ${referral.status.toLowerCase()}`}
                      >
                        {referral.status}
                      </span>
                    </div>

                    <button
                      className="referral-view-btn"
                      onClick={() => openReferral(referral)}
                    >
                      <Eye size={14} />
                      View
                    </button>

                  </div>
                );
              })}

            {!isLoading && !error && sortedReferrals.length === 0 && (
              <div className="referral-empty">No referrals found.</div>
            )}

          </div>
        </>
      )}

      {/* Details Modal */}
      {selectedReferral && (
        <div
          className="referral-modal-overlay"
          onClick={closeReferral}
        >
          <div
            className="referral-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="referral-modal-header">
              <div>
                <span>REFERRAL DETAILS</span>
                <h2>{selectedReferral.id}</h2>
              </div>

              <button onClick={closeReferral}>
                <X size={18} />
              </button>
            </div>

            {selectedFlags.length > 0 && (
              <div className="modal-flag-banner">
                <AlertTriangle size={14} />
                {selectedFlags.join(" · ")}
              </div>
            )}

            <div className="referral-people">
              <div className="person-card">
                <span className="person-label">REFERRER</span>
                <strong>{selectedReferral.referrer}</strong>
                <p>{selectedReferral.referrerEmail || "-"}</p>
              </div>

              <div className="referral-arrow">→</div>

              <div className="person-card">
                <span className="person-label">REFERRED CUSTOMER</span>
                <strong>{selectedReferral.referredUser}</strong>
                <p>{selectedReferral.referredEmail || "-"}</p>
              </div>
            </div>

            <div className="referral-info-card">
              <div className="info-item">
                <span>Referral Code</span>
                <strong>{selectedReferral.code || "-"}</strong>
              </div>

              <div className="info-item">
                <span>Referral Date</span>
                <strong>{selectedReferral.date}</strong>
              </div>

              <div className="info-item">
                <span>Order ID</span>
                <strong>{selectedReferral.orderId || "No order yet"}</strong>
              </div>

              <div className="info-item">
                <span>Order Amount</span>
                <strong>
                  {selectedReferral.orderAmount
                    ? formatCurrency(selectedReferral.orderAmount)
                    : "—"}
                </strong>
              </div>

              <div className="info-item reward-item">
                <span>Reward Points</span>
                <strong>{formatPoints(selectedReferral.reward)}</strong>
              </div>

              <div className="info-item">
                <span>Status</span>
                <strong
                  className={`modal-referral-status ${selectedReferral.status.toLowerCase()}`}
                >
                  {selectedReferral.status}
                </strong>
              </div>
            </div>

            {!isStaff && (
              <>
                <div className="modal-note-section">
                  <label>Note (optional)</label>
                  <textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Reason for approving, rejecting, or adjusting this referral"
                    rows="2"
                    disabled={saving}
                  />
                </div>

                {modalError && (
                  <div className="referral-error modal-error" role="alert" style={{ marginBottom: "1rem" }}>
                    {modalError}
                  </div>
                )}

                <div className="modal-status-actions">
                  <button
                    className="mark-pending-btn"
                    onClick={() => updateReferralStatus("Pending")}
                    disabled={saving || selectedReferral.status === "Pending" || selectedReferral.status === "Completed"}
                  >
                    {saving ? "Saving…" : "Mark Pending"}
                  </button>
                  <button
                    className="mark-completed-btn"
                    onClick={() => updateReferralStatus("Completed")}
                    disabled={saving || selectedReferral.status === "Completed"}
                  >
                    {saving ? "Saving…" : "Mark Completed"}
                  </button>
                </div>
              </>
            )}

          </div>
        </div>
      )}

    </div>
  );
}

export default Referrals;
