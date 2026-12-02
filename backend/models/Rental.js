const mongoose = require("mongoose");

const rentalSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    rentalFee: {
      type: Number,
      required: true,
      min: 0,
    },
    depositAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Active", "Returned", "Overdue", "Cancelled"],
      default: "Pending",
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true });
// Performance indexes for customer rental history and double-booking collision checks
rentalSchema.index({ customerId: 1, createdAt: -1 });
rentalSchema.index({ productId: 1, status: 1, startDate: 1, endDate: 1 });

module.exports = mongoose.model("Rental", rentalSchema);
