const mongoose = require("mongoose");
const Review = require("../models/Review");
const Product = require("../models/Product");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const { createNotification, notifyRoles } = require("../utils/notificationHelper");


const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const ALLOWED_REVIEW_STATUSES = ["Pending", "Approved", "Rejected"];

const refreshProductRating = async (productId) => {
  const [summary] = await Review.aggregate([
    { $match: { productId: new mongoose.Types.ObjectId(productId), status: "Approved" } },
    { $group: { _id: null, averageRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
  ]);
  await Product.findByIdAndUpdate(productId, {
    averageRating: summary ? Math.round(summary.averageRating * 10) / 10 : 0,
    reviewCount: summary?.reviewCount || 0,
  });
};

// Admin/Super Admin: Get all reviews
const getAllReviews = async (req, res, next) => {
  try {
    const { status, productId } = req.query;
    const filter = {};

    if (status && ALLOWED_REVIEW_STATUSES.includes(status)) {
      filter.status = status;
    }
    if (productId && isValidId(productId)) {
      filter.productId = productId;
    }

    const reviews = await Review.find(filter)
      .populate("customerId", "_id name email")
      .populate("productId", "_id name price image")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// Admin/Super Admin: Update review moderation status
const updateReviewStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    if (!status || !ALLOWED_REVIEW_STATUSES.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Must be one of: ${ALLOWED_REVIEW_STATUSES.join(", ")}`,
      });
    }

    const review = await Review.findById(id);
    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    const previousStatus = review.status;
    review.status = status;
    await review.save();
    await refreshProductRating(review.productId);

    const recipientId = review.customerId?._id || review.customerId;
    if (recipientId && previousStatus !== status) {
      await createNotification({
        recipient: recipientId,
        title: "Review status updated",
        message: `Your review has been ${status}.`,
      });
    }

    await review.populate("customerId", "_id name email");
    await review.populate("productId", "_id name");

    res.json({ message: "Review status updated successfully", review });
  } catch (err) {
    next(err);
  }
};

// Admin/Super Admin: Delete review
const deleteReview = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    const review = await Review.findById(id);
    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    await review.deleteOne();
    await refreshProductRating(review.productId);
    res.json({ message: "Review deleted successfully" });
  } catch (err) {
    next(err);
  }
};

// Public: Get approved reviews for a specific product
const getProductReviews = async (req, res, next) => {
  try {
    const { productId } = req.params;

    if (!isValidId(productId)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const reviews = await Review.find({ productId, status: "Approved" })
      .populate("customerId", "_id name")
      .sort({ createdAt: -1 });

    const totalReviews = reviews.length;
    const averageRating =
      totalReviews > 0
        ? (reviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews).toFixed(1)
        : 0;

    res.json({
      productId,
      totalReviews,
      averageRating: Number(averageRating),
      reviews,
    });
  } catch (err) {
    next(err);
  }
};

// Customer: Submit a review for a product
const createProductReview = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const { rating, comment } = req.body;

    if (!isValidId(productId)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    if (rating === undefined || typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be an integer between 1 and 5" });
    }

    if (!comment || typeof comment !== "string" || !comment.trim()) {
      return res.status(400).json({ message: "Review comment is required" });
    }

        const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    // Verify the customer has a delivered order containing this product
    const deliveredOrders = await Order.find({
      userId: req.user._id,
      orderStatus: "Delivered",
    }).select("_id");

    if (!deliveredOrders || deliveredOrders.length === 0) {
      return res.status(403).json({ message: "You can only review products you have purchased and received" });
    }

    const deliveredOrderIds = deliveredOrders.map((o) => o._id);
    const hasBought = await OrderItem.exists({
      orderId: { $in: deliveredOrderIds },
      productId,
    });
    if (!hasBought) {
      return res.status(403).json({ message: "You can only review products you have purchased and received" });
    }

    // Check if customer already reviewed this product
    const existing = await Review.findOne({
      productId,
      customerId: req.user._id,
    });

    if (existing) {
      existing.rating = rating;
      existing.comment = comment.trim();
      existing.status = "Pending"; // Re-queue for moderation on edit
      await existing.save();
      await refreshProductRating(productId);
      return res.json({ message: "Review updated and sent for re-moderation", review: existing });
    }

    const review = await Review.create({
      productId,
      customerId: req.user._id,
      rating,
      comment: comment.trim(),
      status: "Pending", // Must be approved by admin before going live
    });

    await notifyRoles(["admin", "superadmin"], {
      title: "New product review submitted",
      message: `A new ${rating}-star review was submitted for "${product.name}".`,
    });

    res.status(201).json({ message: "Review submitted and pending moderation", review });
  } catch (err) {
    next(err);
  }
};

// Customer: Get logged-in customer's own reviews
const getMyReviews = async (req, res, next) => {
  try {
    // Identity strictly from req.user._id, ignoring any client-provided customerId
    const reviews = await Review.find({ customerId: req.user._id })
      .populate("productId", "_id name price image")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// Customer: Update logged-in customer's own review
const updateMyReview = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rating, comment } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    if (rating === undefined && comment === undefined) {
      return res.status(400).json({ message: "Please provide rating or comment to update" });
    }

    if (rating !== undefined) {
      if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ message: "Rating must be an integer between 1 and 5" });
      }
    }

    if (comment !== undefined) {
      if (!comment || typeof comment !== "string" || !comment.trim()) {
        return res.status(400).json({ message: "Review comment is required" });
      }
    }

    // Find review strictly matching id AND customerId (ownership guard)
    const review = await Review.findOne({
      _id: id,
      customerId: req.user._id,
    });

    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    if (rating !== undefined) {
      review.rating = rating;
    }
    if (comment !== undefined) {
      review.comment = comment.trim();
    }
    // Re-queue for moderation whenever the customer edits content
    review.status = "Pending";

    await review.save();
    await refreshProductRating(review.productId);

    await review.populate("productId", "_id name price image");

    res.json({ message: "Review updated successfully", review });
  } catch (err) {
    next(err);
  }
};

// Customer: Delete logged-in customer's own review
const deleteMyReview = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    // Find review strictly matching id AND customerId (ownership guard)
    const review = await Review.findOne({
      _id: id,
      customerId: req.user._id,
    });

    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    const productId = review.productId;
    await review.deleteOne();
    await refreshProductRating(productId);

    res.json({ message: "Review deleted successfully" });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getAllReviews,
  updateReviewStatus,
  deleteReview,
  getProductReviews,
  createProductReview,
  getMyReviews,
  updateMyReview,
  deleteMyReview,
};
