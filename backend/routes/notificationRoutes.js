const express = require("express");
const {
  getMyNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} = require("../controllers/notificationController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

// All notification routes require authentication.
// No role restriction — any authenticated user may access their own notifications.
router.use(protect);

// ── GET /api/notifications ────────────────────────────────────────────────────
// Returns the authenticated user's notifications + unreadCount.
// Optional ?limit=N (max 100).
router.get("/", getMyNotifications);

// ── PATCH /api/notifications/read-all ────────────────────────────────────────
// Must be defined BEFORE /:id to avoid Express treating "read-all" as an :id.
router.patch("/read-all", markAllNotificationsAsRead);

// ── PATCH /api/notifications/:id/read ────────────────────────────────────────
// Marks one notification as read. Ownership enforced in the controller.
router.patch("/:id/read", markNotificationAsRead);

module.exports = router;
