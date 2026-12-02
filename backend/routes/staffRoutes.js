const express = require("express");
const {
  getStaffDashboard,
  getOrderFulfillmentQueue,
  getOrderPackingSlip,
  dispatchOrder,
  deliverOrder,
  getRentalQueue,
  handoverRental,
  returnRental,
  getStaffInventory,
  lookupCustomer,
  // New staff-extended endpoints
  updateStaffInventoryStock,
  getStaffAllOrders,
  getStaffAllRentals,
  getStaffAllCustomers,
  getStaffAllReviews,
  getStaffAppReviews,
  getStaffReferrals,
} = require("../controllers/staffController");
const { updateOrderStatus } = require("../controllers/adminController");
const { protect, restrictTo } = require("../middleware/authMiddleware");

const router = express.Router();

// All staff endpoints are accessible by staff, admin, and superadmin
router.use(protect, restrictTo("staff", "admin", "superadmin"));

// ── Staff Task Dashboard ────────────────────────────────────────────────────
router.get("/dashboard", getStaffDashboard);

// ── Order Fulfillment & Logistics ───────────────────────────────────────────
// Operational queue: active/in-flight orders only
router.get("/orders/queue", getOrderFulfillmentQueue);
// Full historical order list (all statuses) — read-only for staff
router.get("/orders/all", getStaffAllOrders);
router.get("/orders/:id/packing-slip", getOrderPackingSlip);
router.patch("/orders/:id/dispatch", dispatchOrder);
router.patch("/orders/:id/deliver", deliverOrder);
router.put("/orders/:id/status", updateOrderStatus);

// ── Rental Counter (Pickup & Return) ────────────────────────────────────────
// Operational queue: Approved + Active rentals only
router.get("/rentals/queue", getRentalQueue);
// Full rental record list (all statuses) — read-only for staff
router.get("/rentals/all", getStaffAllRentals);
router.patch("/rentals/:id/handover", handoverRental);
router.patch("/rentals/:id/return", returnRental);

// ── Inventory & Stock ────────────────────────────────────────────────────────
// Read-only inventory checklist
router.get("/inventory", getStaffInventory);
// Stock update: absolute set (stock) or relative delta (adjustment)
router.patch("/inventory/:id", updateStaffInventoryStock);

// ── Customer Lookup & Listing ────────────────────────────────────────────────
// Targeted search by email / phone / name (existing)
router.get("/customers/lookup", lookupCustomer);
// Full paginated customer list — read-only for staff (?page=&limit=)
router.get("/customers", getStaffAllCustomers);

// ── Product Reviews (read-only for staff) ───────────────────────────────────
// All reviews including Pending / Rejected (?status=&productId=)
router.get("/reviews", getStaffAllReviews);

// ── App Reviews (read-only for staff) ───────────────────────────────────────
router.get("/app-reviews", getStaffAppReviews);

// ── Referrals (read-only for staff) ─────────────────────────────────────────
// Referral list to answer customer support queries (?status=)
router.get("/referrals", getStaffReferrals);

module.exports = router;
