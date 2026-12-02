const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    shippingAddress: {
      street: { type: String, required: true, trim: true },
      city: { type: String, required: true, trim: true },
      state: { type: String, required: true, trim: true },
      pincode: { type: String, required: true, trim: true },
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    orderStatus: {
      type: String,
      enum: [
        "Order Placed",
        "Confirmed",
        "Processing",
        "Shipped",
        "Delivered",
        "Cancelled",
      ],
      default: "Order Placed",
    },
    trackingNumber: {
      type: String,
      trim: true,
      default: "",
    },
    courier: {
      type: String,
      trim: true,
      default: "",
    },
    referralId: { type: mongoose.Schema.Types.ObjectId, ref: "Referral", default: null },
    referralDiscount: { type: Number, default: 0, min: 0 },
    rewardPointsRedeemed: { type: Number, default: 0, min: 0 },
    rewardPointsDiscount: { type: Number, default: 0, min: 0 },
    originalAmount: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: "", uppercase: true, trim: true },
    couponDiscount: { type: Number, default: 0, min: 0 },
    deliveredAt: { type: Date, default: null },
    paymentStatus: {
      type: String,
      enum: ["Unpaid", "Paid", "Failed"],
      default: "Unpaid",
    },
    paymentMethod: {
      type: String,
      default: null,
      trim: true,
    },
    transactionId: {
      type: String,
      default: null,
      trim: true,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationState: {
      stockRestored: { type: Boolean, default: false },
      restoredItems: [{ type: mongoose.Schema.Types.ObjectId }],
      unrestoredItems: [{ type: mongoose.Schema.Types.ObjectId }],
      couponReversed: { type: Boolean, default: false },
      referralCancelled: { type: Boolean, default: false },
      rewardPointsRestored: { type: Boolean, default: false },
      notified: { type: Boolean, default: false },
      recoveringUntil: { type: Date, default: null },
      recoveryLeaseToken: { type: String, default: null },
      requiresManualReview: { type: Boolean, default: false },
      discrepancies: [
        {
          type: { type: String },
          itemId: { type: mongoose.Schema.Types.ObjectId, default: null },
          productId: { type: mongoose.Schema.Types.ObjectId, default: null },
          couponCode: { type: String, default: null },
          message: { type: String, default: "" },
          recordedAt: { type: Date, default: Date.now },
        },
      ],
    },
  },
  { timestamps: true });
// Performance indexes for customer order history, staff queues, and status filtering
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1 });
orderSchema.index({ referralId: 1 });
orderSchema.index({ orderStatus: 1, "cancellationState.stockRestored": 1 });

module.exports = mongoose.model("Order", orderSchema);
