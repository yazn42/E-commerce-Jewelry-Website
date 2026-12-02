const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const {
  registerUser,
  loginUser,
  getMe,
  logoutUser,
  changePassword,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
} = require("../controllers/authController");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  keyGenerator: (req) => {
    const email = req.body && req.body.email ? String(req.body.email).toLowerCase().trim() : "";
    return `${ipKeyGenerator(req)}_${email}`;
  },
  message: {
    message: "Too many authentication attempts. Please try again after 15 minutes.",
  },
});

// ── Existing public auth routes ──────────────────────────────────────────────
router.post("/register", authLimiter, registerUser);
router.post("/login", authLimiter, loginUser);
router.post("/forgot-password", authLimiter, forgotPassword);
router.post("/verify-reset-otp", authLimiter, verifyResetOtp);
router.post("/reset-password", authLimiter, resetPassword);

// ── Existing protected auth routes ──────────────────────────────────────────
router.get("/me", protect, getMe);
router.post("/logout", protect, logoutUser);

// ── Self-service password change ─────────────────────────────────────────────
router.put(
  "/change-password",
  protect,
  restrictTo("customer", "staff", "admin", "superadmin"),
  changePassword
);

module.exports = router;
