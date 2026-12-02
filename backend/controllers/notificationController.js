const mongoose = require("mongoose");
const Notification = require("../models/Notification");

// Maximum notifications returned per request to prevent unbounded payloads.
const MAX_LIMIT = 100;

// ===========================================================================
// GET /api/notifications
// Returns notifications belonging to the authenticated user only.
// Supports an optional ?limit=N query parameter (max MAX_LIMIT).
// unreadCount is calculated directly from the database — never hardcoded.
//
// IMPORTANT: This endpoint returns an empty list until notification producers
// (e.g. order placed, rental approved, review submitted) are connected.
// See Notification model at models/Notification.js for how to create records.
// ===========================================================================
const getMyNotifications = async (req, res, next) => {
  try {
    const rawLimit = parseInt(req.query.limit, 10);
    const limit = rawLimit > 0 && rawLimit <= MAX_LIMIT ? rawLimit : MAX_LIMIT;

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipient: req.user._id })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select("title message isRead createdAt"),
      Notification.countDocuments({ recipient: req.user._id, isRead: false }),
    ]);

    const formatted = notifications.map((n) => ({
      id: n._id,
      title: n.title,
      message: n.message,
      isRead: n.isRead,
      createdAt: n.createdAt,
    }));

    res.json({ notifications: formatted, unreadCount });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// PATCH /api/notifications/:id/read
// Marks a single notification as read.
// Ownership is enforced: query includes both _id AND recipient so another
// user's notification is indistinguishable from a nonexistent one (404).
// ===========================================================================
const markNotificationAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid notification ID" });
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: id, recipient: req.user._id },
      { isRead: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }

    res.json({
      message: "Notification marked as read",
      notification: { id: notification._id, isRead: notification.isRead },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// PATCH /api/notifications/read-all
// Marks ALL unread notifications belonging to the authenticated user as read.
// Only affects the authenticated user's own notifications.
// ===========================================================================
const markAllNotificationsAsRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { isRead: true }
    );

    res.json({
      message: "All notifications marked as read",
      markedCount: result.modifiedCount,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyNotifications, markNotificationAsRead, markAllNotificationsAsRead };
