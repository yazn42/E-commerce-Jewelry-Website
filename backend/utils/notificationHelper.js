const User = require("../models/User");
const Notification = require("../models/Notification");

/**
 * Creates an in-app notification record for a user.
 * Wrapped in try/catch so notification failures never break or rollback
 * the primary business operation.
 *
 * @param {Object} params
 * @param {string|import("mongoose").Types.ObjectId} params.recipient - The target User ID.
 * @param {string} params.title - Notification title.
 * @param {string} params.message - Notification message body.
 * @returns {Promise<Object|null>} The created Notification document, or null if omitted/failed.
 */
const createNotification = async ({ recipient, title, message }) => {
  try {
    if (!recipient || !title || !message) {
      console.warn("createNotification called with missing required parameters:", {
        recipient,
        title,
        message,
      });
      return null;
    }

    const notification = await Notification.create({
      recipient,
      title: String(title).trim(),
      message: String(message).trim(),
    });

    return notification;
  } catch (err) {
    console.error("Failed to create in-app notification:", err.message);
    return null;
  }
};

/**
 * Batch-creates notification records for all active users matching the specified roles.
 * Uses Notification.insertMany() and is wrapped in try/catch so failure never affects
 * the primary business operation.
 *
 * @param {string[]} roles - Array of user roles (e.g., ["staff", "admin", "superadmin"]).
 * @param {Object} params
 * @param {string} params.title - Notification title.
 * @param {string} params.message - Notification message body.
 * @returns {Promise<Array>} The created Notification documents, or empty array if failed/none found.
 */
const notifyRoles = async (roles, { title, message }) => {
  try {
    if (!Array.isArray(roles) || roles.length === 0 || !title || !message) {
      return [];
    }

    const users = await User.find({
      role: { $in: roles },
      isActive: true,
    }).select("_id");

    if (!users || users.length === 0) {
      return [];
    }

    const docs = users.map((user) => ({
      recipient: user._id,
      title: String(title).trim(),
      message: String(message).trim(),
    }));

    const notifications = await Notification.insertMany(docs, { ordered: false });
    return notifications;
  } catch (err) {
    console.error("Failed to batch create in-app notifications for roles:", err.message);
    return [];
  }
};

/**
 * Convenience helper to notify active staff, admin, and superadmin users.
 * Optionally accepts a custom roles array (defaults to ["staff", "admin", "superadmin"]).
 *
 * @param {Object} params
 * @param {string} params.title - Notification title.
 * @param {string} params.message - Notification message body.
 * @param {string[]} [params.roles] - Optional override of target roles.
 * @returns {Promise<Array>}
 */
const notifyStaffAndAdmins = async ({ title, message, roles = ["staff", "admin", "superadmin"] }) => {
  return notifyRoles(roles, { title, message });
};

module.exports = {
  createNotification,
  notifyRoles,
  notifyStaffAndAdmins,
};
