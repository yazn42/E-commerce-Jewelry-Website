const mongoose = require("mongoose");
const AppReview = require("../models/AppReview");
const { createNotification, notifyRoles } = require("../utils/notificationHelper");

const ALLOWED_APP_REVIEW_STATUSES = ["Pending", "Approved", "Rejected"];

// Admin / Superadmin / Staff: List all app reviews (supports optional ?status= filter)
const listAppReviews = async (req, res, next) => {
  try {
    const { status } = req.query;
    const filter = {};

    if (status && ALLOWED_APP_REVIEW_STATUSES.includes(status)) {
      filter.status = status;
    }

    const reviews = await AppReview.find(filter)
      .populate("customerId", "name email")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// Public / Customer: List approved app reviews only
const getPublicAppReviews = async (req, res, next) => {
  try {
    const reviews = await AppReview.find({ status: "Approved" })
      .populate("customerId", "name email")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// Customer: Create a new app review (defaults to Pending status)
const createAppReview = async (req, res, next) => {
  try {
    const { rating, comment } = req.body;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !comment?.trim()) {
      return res.status(400).json({ message: "Rating (1-5) and review are required" });
    }

    const review = await AppReview.create({
      customerId: req.user._id,
      rating,
      comment: comment.trim(),
    });

    await notifyRoles(["admin", "superadmin"], {
      title: "New app review submitted",
      message: `A new ${rating}-star app review is pending moderation.`,
    });

    res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
};

// Admin / Superadmin: Update app review moderation status
const updateAppReviewStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid app review ID" });
    }

    if (!status || !ALLOWED_APP_REVIEW_STATUSES.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Must be one of: ${ALLOWED_APP_REVIEW_STATUSES.join(", ")}`,
      });
    }

    const review = await AppReview.findById(id);
    if (!review) {
      return res.status(404).json({ message: "App review not found" });
    }

    const previousStatus = review.status;
    review.status = status;
    await review.save();
    await review.populate("customerId", "name email");

    const recipientId = review.customerId?._id || review.customerId;
    if (recipientId && previousStatus !== status) {
      await createNotification({
        recipient: recipientId,
        title: "Review status updated",
        message: `Your review has been ${status}.`,
      });
    }

    res.json({
      message: "App review status updated successfully",
      review,
    });
  } catch (err) {
    next(err);
  }
};

// Admin / Superadmin: Delete app review
const deleteAppReview = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid app review ID" });
    }

    const review = await AppReview.findByIdAndDelete(req.params.id);
    if (!review) {
      return res.status(404).json({ message: "App review not found" });
    }

    res.json({ message: "App review deleted successfully" });
  } catch (err) {
    next(err);
  }
};

// Safe, idempotent backfill for legacy reviews without status
const backfillAppReviewStatuses = async () => {
  return await AppReview.updateMany(
    {
      $or: [
        { status: { $exists: false } },
        { status: null },
      ],
    },
    { $set: { status: "Approved" } }
  );
};

module.exports = {
  ALLOWED_APP_REVIEW_STATUSES,
  listAppReviews,
  getPublicAppReviews,
  createAppReview,
  updateAppReviewStatus,
  deleteAppReview,
  backfillAppReviewStatuses,
};
