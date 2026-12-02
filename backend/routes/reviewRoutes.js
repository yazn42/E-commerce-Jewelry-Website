const express = require("express");
const {
  getProductReviews,
  createProductReview,
  getMyReviews,
  updateMyReview,
  deleteMyReview,
} = require("../controllers/reviewController");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();

// Customer "my-reviews" route (registered before /:id so it is not treated as an ID)
router.get("/my-reviews", protect, restrictTo("customer"), getMyReviews);

// Product reviews routes
router.get("/product/:productId", getProductReviews);
router.post("/product/:productId", protect, restrictTo("customer"), createProductReview);

// Customer review update & delete routes
router.put("/:id", protect, restrictTo("customer"), updateMyReview);
router.delete("/:id", protect, restrictTo("customer"), deleteMyReview);

module.exports = router;
