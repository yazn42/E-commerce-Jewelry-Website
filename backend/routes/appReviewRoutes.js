const express = require("express");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const { createAppReview, getPublicAppReviews } = require("../controllers/appReviewController");

const router = express.Router();

// Public: Get approved app reviews
router.get("/", getPublicAppReviews);

// Customer: Submit a new app review
router.post("/", protect, restrictTo("customer"), createAppReview);

module.exports = router;
