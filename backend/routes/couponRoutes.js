const express = require("express");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const {
  validateCoupon,
  getAvailableCoupons,
} = require("../controllers/couponController");

const router = express.Router();

router.get("/available", getAvailableCoupons);
router.post("/validate", protect, restrictTo("customer"), validateCoupon);

module.exports = router;
