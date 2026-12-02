import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  CheckCheck,
  CircleUserRound,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  X,
  LineChart,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/AuthContext";
import { api, errorMessage } from "../../lib/api";
import LogoutConfirmationModal from "./LogoutConfirmationModal";
import "./HeaderActions.css";

function ResetPasswordModal({ onClose }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [visibleFields, setVisibleFields] = useState({});
  const [error, setError] = useState("");

  const toggleVisibility = (field) => {
    setVisibleFields((current) => ({ ...current, [field]: !current[field] }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    setError("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("Complete all password fields.");
      return;
    }
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setError("Password changes are not available yet. Backend support is required.");
  };

  const passwordField = (label, value, setValue, field, autoComplete) => (
    <label className="auth-modal-field" htmlFor={`reset-${field}`} key={field}>
      {label}
      <span className="auth-password-input">
        <input
          id={`reset-${field}`}
          type={visibleFields[field] ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <button
          type="button"
          className="auth-password-toggle"
          aria-label={`${visibleFields[field] ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={() => toggleVisibility(field)}
        >
          {visibleFields[field] ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
    </label>
  );

  return (
    <div className="auth-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-password-title"
      >
        <div className="auth-modal-header">
          <div>
            <span className="auth-modal-eyebrow">ACCOUNT SECURITY</span>
            <h2 id="reset-password-title">Reset Password</h2>
          </div>
          <button className="auth-modal-close" type="button" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <p className="auth-modal-description">
          Choose a new password for your account.
        </p>

        <form className="auth-modal-form" onSubmit={handleSubmit}>
          {passwordField("Current Password", currentPassword, setCurrentPassword, "current", "current-password")}
          {passwordField("New Password", newPassword, setNewPassword, "new", "new-password")}
          {passwordField("Confirm New Password", confirmPassword, setConfirmPassword, "confirm", "new-password")}
          {error && <p className="auth-modal-error" role="alert">{error}</p>}
          <button className="auth-modal-submit" type="submit">Reset Password</button>
        </form>
        <p className="auth-modal-support-note">
          Your password is not stored in this page. Password changes require a backend endpoint.
        </p>
      </section>
    </div>
  );
}

import { getNotificationRoute } from "../../utils/notificationUtils";


function HeaderActions() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const [openPopover, setOpenPopover] = useState(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showLogoutConfirmation, setShowLogoutConfirmation] = useState(false);

  // Notification state
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState("");

  const role = user?.role?.toUpperCase() || "";

  const fetchNotifications = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoadingNotifications(true);
    setNotificationError("");
    try {
      const data = await api.get("/notifications?limit=30");
      setNotifications(data.notifications || []);
      setUnreadCount(Number(data.unreadCount) || 0);
    } catch (err) {
      setNotificationError(errorMessage(err));
    } finally {
      if (!isSilent) setLoadingNotifications(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let isMounted = true;

    const loadInitialNotifications = async () => {
      setLoadingNotifications(true);
      setNotificationError("");
      try {
        const data = await api.get("/notifications?limit=30");
        if (!isMounted) return;
        setNotifications(data.notifications || []);
        setUnreadCount(Number(data.unreadCount) || 0);
      } catch (err) {
        if (!isMounted) return;
        setNotificationError(errorMessage(err));
      } finally {
        if (isMounted) setLoadingNotifications(false);
      }
    };

    loadInitialNotifications();

    const handleFocus = () => fetchNotifications(true);
    window.addEventListener("focus", handleFocus);

    const intervalId = window.setInterval(() => {
      fetchNotifications(true);
    }, 60000);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
    };
  }, [user, fetchNotifications]);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpenPopover(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenPopover(null);
        setShowResetModal(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const togglePopover = (popover) => {
    setOpenPopover((current) => {
      const next = current === popover ? null : popover;
      if (next === "notifications") {
        fetchNotifications(true);
      }
      return next;
    });
  };

  const handleMarkAsRead = async (id, isRead) => {
    if (isRead) return;
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await api.patch("/notifications/read-all");
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
    }
  };

  const handleNotificationClick = (notification) => {
    if (!notification) return;
    if (!notification.isRead) {
      handleMarkAsRead(notification.id, false);
    }
    setOpenPopover(null);
    const targetRoute = getNotificationRoute(notification, role);
    navigate(targetRoute);
  };

  const handleLogout = async () => {
    setOpenPopover(null);
    await logout();
    navigate("/admin/login", { replace: true });
  };

  const formatNotificationTime = (dateStr) => {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };

  if (!user || !["staff", "admin", "superadmin"].includes(user.role?.toLowerCase())) {
    return null;
  }

  return (
    <>
      <div className="admin-header-actions" ref={containerRef}>
        {role === "SUPERADMIN" && (
          <button
            type="button"
            className="admin-header-icon-button"
            aria-label="Analytics"
            onClick={() => {
              setOpenPopover(null);
              navigate("/admin/Analytics");
            }}
            title="Analytics"
          >
            <LineChart size={22} strokeWidth={1.7} />
          </button>
        )}

        

        <div className="admin-header-popover-anchor">
          <button
            type="button"
            className={`admin-header-icon-button${openPopover === "notifications" ? " is-open" : ""}`}
            aria-label="Notifications"
            aria-expanded={openPopover === "notifications"}
            onClick={() => togglePopover("notifications")}
          >
            <Bell size={22} strokeWidth={1.7} />
            {unreadCount > 0 && (
              <span className="admin-notification-badge" aria-label={`${unreadCount} unread`}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>
          {openPopover === "notifications" && (
            <section
              className="admin-header-popover admin-notifications-popover"
              aria-label="Notifications"
            >
              <div className="admin-notifications-header">
                <div className="admin-notifications-title-row">
                  <h3>Notifications</h3>
                  {unreadCount > 0 && (
                    <span className="admin-notifications-unread-pill">
                      {unreadCount} new
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    className="admin-notifications-mark-all"
                    onClick={handleMarkAllAsRead}
                  >
                    <CheckCheck size={14} />
                    Mark all as read
                  </button>
                )}
              </div>

              {loadingNotifications && notifications.length === 0 ? (
                <div className="admin-notifications-loading">Loading notifications...</div>
              ) : notificationError && notifications.length === 0 ? (
                <div className="admin-notifications-error">{notificationError}</div>
              ) : notifications.length === 0 ? (
                <div className="admin-notifications-empty">
                  <p>You&apos;re all caught up.</p>
                </div>
              ) : (
                <ul className="admin-notifications-list">
                  {notifications.map((notification) => (
                    <li key={notification.id}>
                      <button
                        type="button"
                        className={`admin-notification-item${!notification.isRead ? " is-unread" : ""}`}
                        onClick={() => handleNotificationClick(notification)}
                      >
                        <div className="admin-notification-content">
                          <div className="admin-notification-top">
                            <strong>{notification.title}</strong>
                            <span className="admin-notification-time">
                              {formatNotificationTime(notification.createdAt)}
                            </span>
                          </div>
                          <p>{notification.message}</p>
                        </div>
                        {!notification.isRead && (
                          <span className="admin-notification-dot" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
        <div className="admin-header-popover-anchor">
          <button
            type="button"
            className={`admin-header-icon-button${openPopover === "profile" ? " is-open" : ""}`}
            aria-label="Profile menu"
            aria-expanded={openPopover === "profile"}
            onClick={() => togglePopover("profile")}
          >
            <CircleUserRound size={22} strokeWidth={1.7} />
          </button>
          {openPopover === "profile" && (
            <section className="admin-header-popover admin-profile-popover" aria-label="Profile menu">
              <div className="admin-profile-summary">
                <span className="admin-profile-avatar"><CircleUserRound size={25} /></span>
                <div className="admin-profile-identity">
                  <strong>{user.name || "Account"}</strong>
                  <span>{user.email || "No email registered"}</span>
                  <span className="admin-profile-role">{role}</span>
                </div>
              </div>
              <div className="admin-profile-actions">
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    setShowResetModal(true);
                  }}
                >
                  <KeyRound size={17} />
                  Change Password
                </button>
                <button
                  type="button"
                  className="admin-profile-logout-btn"
                  onClick={() => {
                    setOpenPopover(null);
                    setShowLogoutConfirmation(true);
                  }}
                >
                  <LogOut size={17} />
                  Logout
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
      {showResetModal && <ResetPasswordModal onClose={() => setShowResetModal(false)} />}
      {showLogoutConfirmation && (
        <LogoutConfirmationModal
          onClose={() => setShowLogoutConfirmation(false)}
          onConfirm={handleLogout}
        />
      )}
    </>
  );
}

export default HeaderActions;
