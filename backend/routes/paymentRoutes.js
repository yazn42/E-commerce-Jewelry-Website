const express = require("express");
const router = express.Router();
const { protect, restrictTo } = require("../middleware/authMiddleware");
const {
  dummyPay,
  getMyPayments,
  getPaymentByOrder,
  getAllPayments,
} = require("../controllers/paymentController");

// Customer routes (require authentication + customer role)
router.post(
  "/dummy-pay",
  protect,
  restrictTo("customer"),
  dummyPay
);

router.get(
  "/my-payments",
  protect,
  restrictTo("customer"),
  getMyPayments
);

router.get(
  "/order/:orderId",
  protect,
  restrictTo("customer"),
  getPaymentByOrder
);

// Admin / Superadmin route
router.get(
  "/",
  protect,
  restrictTo("admin", "superadmin"),
  getAllPayments
);

module.exports = router;
