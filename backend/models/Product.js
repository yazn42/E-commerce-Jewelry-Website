const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    price: { type: Number, required: true, min: 0 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
    material: { type: String, trim: true, default: "" },
    weight: { type: String, trim: true, default: "" },
    size: { type: String, trim: true, default: "" },
    status: {
      type: String,
      enum: ["Active", "Inactive", "Out of Stock"],
      default: "Active",
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Kept alongside image for backwards compatibility with existing clients.
    images: {
  type: [
    {
      url: { type: String, default: "" },
      publicId: { type: String, default: "" },
    },
  ],
  validate: {
    validator: function (images) {
      return images.length <= 6;
    },
    message: "A product can have a maximum of 6 images",
  },
  default: [],
},
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    available: { type: Boolean, default: true },
    isRental: { type: Boolean, default: false },
    restoredOrderItems: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "OrderItem" }],
      default: [],
      select: false,
    },
  },
  { timestamps: true });
// Indexes for fast catalogue querying, filtering, and sorting
productSchema.index({ category: 1, available: 1, price: 1 });
productSchema.index({ status: 1, available: 1 });
productSchema.index({ isRental: 1, category: 1 });
productSchema.index({ createdAt: -1 });
productSchema.index({ name: "text", description: "text" });

module.exports = mongoose.model("Product", productSchema);
