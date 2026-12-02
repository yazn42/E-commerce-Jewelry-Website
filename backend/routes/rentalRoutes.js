const express = require("express");
const {
  getMyRentals,
  requestRental,
  getRentalById,
} = require("../controllers/rentalController");
const {
  getRentalCategories,
  getRentalCategoryById,
  createRentalCategory,
  updateRentalCategory,
  deleteRentalCategory,
  getRentalItems,
  getRentalItemById,
  createRentalItem,
  updateRentalItem,
  deleteRentalItem,
} = require("../controllers/rentalCategoryController");
const { protect, restrictTo } = require("../middleware/authMiddleware");
const upload = require("../middleware/uploadMiddleware");

const router = express.Router();
const itemUpload = upload.array("images", 6);

// ── Rental Categories ────────────────────────────────────────────────────────
router.get("/categories", getRentalCategories);
router.get("/categories/:id", getRentalCategoryById);
router.post("/categories", protect, restrictTo("admin", "superadmin"), createRentalCategory);
router.put("/categories/:id", protect, restrictTo("admin", "superadmin"), updateRentalCategory);
router.delete("/categories/:id", protect, restrictTo("admin", "superadmin"), deleteRentalCategory);

// ── Rental Items ─────────────────────────────────────────────────────────────
router.get("/items", getRentalItems);
router.get("/items/:id", getRentalItemById);
router.post("/items", protect, restrictTo("admin", "superadmin"), itemUpload, createRentalItem);
router.put("/items/:id", protect, restrictTo("admin", "superadmin"), itemUpload, updateRentalItem);
router.delete("/items/:id", protect, restrictTo("admin", "superadmin"), deleteRentalItem);

// ── Rental Bookings ──────────────────────────────────────────────────────────
router.post("/", protect, restrictTo("customer"), requestRental);
router.get("/my", protect, restrictTo("customer"), getMyRentals);
router.get("/:id", protect, getRentalById);

module.exports = router;
