const mongoose = require("mongoose");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const Rental = require("../models/Rental");
const Product = require("../models/Product");
const User = require("../models/User");
const { createNotification } = require("../utils/notificationHelper");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// ===========================================================================
// STAFF DASHBOARD — GET /api/staff/dashboard
// Operational work queue metrics (no financial revenue or profit margin).
// ===========================================================================
const getStaffDashboard = async (req, res, next) => {
  try {
    const ordersToPackCount = await Order.countDocuments({
      orderStatus: { $in: ["Confirmed", "Processing", "Order Placed"] },
    });
    const ordersInTransitCount = await Order.countDocuments({
      orderStatus: "Shipped",
    });
    const rentalsToHandoverCount = await Rental.countDocuments({
      status: "Approved",
    });
    const rentalsOutCount = await Rental.countDocuments({
      status: "Active",
    });
    const lowStockCount = await Product.countDocuments({
      stock: { $lte: 5 },
    });

    res.json({
      tasks: {
        ordersToPackCount,
        ordersInTransitCount,
        rentalsToHandoverCount,
        rentalsOutCount,
        lowStockCount,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ORDER FULFILLMENT QUEUE — GET /api/staff/orders/queue
// Orders awaiting processing, packing, or shipment.
// ===========================================================================
const getOrderFulfillmentQueue = async (req, res, next) => {
  try {
    const { status } = req.query;
    let statusFilter = { $in: ["Order Placed", "Confirmed", "Processing", "Shipped"] };

    if (status) {
      statusFilter = status;
    }

    const orders = await Order.find({ orderStatus: statusFilter })
      .populate("userId", "_id name email phone address")
      .sort({ createdAt: 1 })
      .lean();

    const orderIds = orders.map((o) => o._id);
    const allItems = await OrderItem.find({ orderId: { $in: orderIds } }).lean();

    const itemsCountByOrderId = {};
    for (const item of allItems) {
      const oid = item.orderId.toString();
      itemsCountByOrderId[oid] = (itemsCountByOrderId[oid] || 0) + item.quantity;
    }

    const formattedOrders = orders.map((order) => ({
      _id: order._id,
      userId: order.userId,
      orderStatus: order.orderStatus,
      shippingAddress: order.shippingAddress,
      phone: order.phone,
      trackingNumber: order.trackingNumber || "",
      courier: order.courier || "",
      totalItems: itemsCountByOrderId[order._id.toString()] || 0,
      createdAt: order.createdAt,
    }));

    res.json({ queue: formattedOrders });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ORDER PACKING SLIP — GET /api/staff/orders/:id/packing-slip
// Detailed item checklist and recipient delivery details for warehouse packing.
// ===========================================================================
const getOrderPackingSlip = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(id).populate("userId", "_id name email phone");
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const items = await OrderItem.find({ orderId: order._id });

    res.json({
      packingSlip: {
        orderId: order._id,
        recipient: {
          name: order.userId ? order.userId.name : "Customer",
          phone: order.phone,
          shippingAddress: order.shippingAddress,
        },
        orderStatus: order.orderStatus,
        trackingNumber: order.trackingNumber || "",
        courier: order.courier || "",
        items: items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
        })),
        totalItemsCount: items.reduce((sum, item) => sum + item.quantity, 0),
        generatedAt: new Date(),
      },
    });
  } catch (err) {
    next(err);
  }
};

const ALLOWED_STATUS_TRANSITIONS = {
  "Order Placed": ["Confirmed", "Cancelled"],
  "Confirmed": ["Processing", "Cancelled"],
  "Processing": ["Shipped", "Cancelled"],
  "Shipped": ["Delivered", "Cancelled"],
  "Delivered": [],
  "Cancelled": [],
};

// ===========================================================================
// DISPATCH ORDER — PATCH /api/staff/orders/:id/dispatch
// Advance order status to "Shipped" with courier and tracking number.
// ===========================================================================
const dispatchOrder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { courier, trackingNumber } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (!ALLOWED_STATUS_TRANSITIONS[order.orderStatus]?.includes("Shipped")) {
      // If they try to skip Confirmed/Processing, we still want to reward the referral if they forcefully jump to Shipped.
      // But to follow the rules exactly as Admin, we reject invalid transitions.
      return res.status(400).json({ 
        message: `Cannot dispatch order from status "${order.orderStatus}". Order must be in "Processing" status first.` 
      });
    }

    order.orderStatus = "Shipped";
    if (courier) order.courier = courier.trim();
    if (trackingNumber) order.trackingNumber = trackingNumber.trim();
    await order.save();

    if (order.userId) {
      await createNotification({
        recipient: order.userId,
        title: "Order status updated",
        message: `Your order #${order._id} is now Shipped.`,
      });
    }

    res.json({
      message: "Order dispatched successfully",
      order: {
        _id: order._id,
        orderStatus: order.orderStatus,
        courier: order.courier,
        trackingNumber: order.trackingNumber,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// DELIVER ORDER — PATCH /api/staff/orders/:id/deliver
// Advance order status to "Delivered".
// ===========================================================================
const deliverOrder = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (!ALLOWED_STATUS_TRANSITIONS[order.orderStatus]?.includes("Delivered")) {
      return res.status(400).json({ 
        message: `Cannot deliver order from status "${order.orderStatus}". Order must be "Shipped" first.` 
      });
    }

    order.orderStatus = "Delivered";
    order.deliveredAt = new Date();
    await order.save();

    if (order.userId) {
      await createNotification({
        recipient: order.userId,
        title: "Order status updated",
        message: `Your order #${order._id} is now Delivered.`,
      });
    }

    res.json({
      message: "Order marked as Delivered",
      order: {
        _id: order._id,
        orderStatus: order.orderStatus,
        deliveredAt: order.deliveredAt,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// RENTAL QUEUE — GET /api/staff/rentals/queue
// Rentals awaiting pickup/handover (Approved) or return inspection (Active).
// ===========================================================================
const getRentalQueue = async (req, res, next) => {
  try {
    const { status } = req.query;
    let filter = { status: { $in: ["Approved", "Active"] } };

    if (status && ["Approved", "Active"].includes(status)) {
      filter.status = status;
    }

    const rentals = await Rental.find(filter)
      .populate("customerId", "_id name email phone")
      .populate("productId", "_id name price image")
      .sort({ startDate: 1 });

    res.json({ queue: rentals });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// RENTAL HANDOVER — PATCH /api/staff/rentals/:id/handover
// Customer pickup / dispatch: advance from "Approved" to "Active".
// ===========================================================================
const handoverRental = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { handoverNotes } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid rental ID" });
    }

    const rental = await Rental.findById(id);
    if (!rental) {
      return res.status(404).json({ message: "Rental not found" });
    }

    if (rental.status !== "Approved") {
      return res.status(400).json({
        message: `Only Approved rentals can be handed over. Current status: ${rental.status}`,
      });
    }

    rental.status = "Active";
    if (handoverNotes) {
      rental.notes = rental.notes
        ? `${rental.notes} | Handover: ${handoverNotes.trim()}`
        : `Handover: ${handoverNotes.trim()}`;
    }
    await rental.save();

    res.json({
      message: "Rental marked as Active (Jewellery handed over to customer)",
      rental,
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// RENTAL RETURN — PATCH /api/staff/rentals/:id/return
// Physical return & condition inspection: advance from "Active" to "Returned".
// ===========================================================================
const returnRental = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { inspectionNotes } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid rental ID" });
    }

    const rental = await Rental.findById(id);
    if (!rental) {
      return res.status(404).json({ message: "Rental not found" });
    }

    if (rental.status !== "Active") {
      return res.status(400).json({
        message: `Only Active rentals can be returned. Current status: ${rental.status}`,
      });
    }

    rental.status = "Returned";
    if (inspectionNotes) {
      rental.notes = rental.notes
        ? `${rental.notes} | Return Inspection: ${inspectionNotes.trim()}`
        : `Return Inspection: ${inspectionNotes.trim()}`;
    }
    await rental.save();

    res.json({
      message: "Rental marked as Returned (Inspection completed)",
      rental,
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// INVENTORY CHECKLIST (READ-ONLY) — GET /api/staff/inventory
// Staff can view stock quantities and categories (cannot modify prices/catalog).
// ===========================================================================
const getStaffInventory = async (req, res, next) => {
  try {
    const products = await Product.find()
      .populate("category", "name")
      .select("name category price stock available image")
      .sort({ stock: 1 });

    res.json({
      totalProducts: products.length,
      inventory: products,
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// CUSTOMER SUPPORT LOOKUP — GET /api/staff/customers/lookup
// Safe search for customer contact/address to resolve delivery/tracking queries.
// ===========================================================================
const lookupCustomer = async (req, res, next) => {
  try {
    const { email, phone, name } = req.query;

    if (!email && !phone && !name) {
      return res.status(400).json({ message: "Provide email, phone, or name to search" });
    }

    const query = { role: "customer" };
    if (email) query.email = email.toLowerCase().trim();
    if (phone) query.phone = phone.trim();
    if (name) query.name = { $regex: name.trim(), $options: "i" };

    const customers = await User.find(query)
      .select("_id name email phone address createdAt")
      .limit(10)
      .lean();

    // Aggregate order counts for the matched customers in one query
    if (customers.length > 0) {
      const customerIds = customers.map((c) => c._id);
      const orderCounts = await Order.aggregate([
        { $match: { userId: { $in: customerIds } } },
        { $group: { _id: "$userId", count: { $sum: 1 } } },
      ]);
      const countMap = {};
      for (const row of orderCounts) {
        countMap[row._id.toString()] = row.count;
      }
      for (const c of customers) {
        c.orderCount = countMap[c._id.toString()] || 0;
      }
    }

    res.json({ customers });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// INVENTORY STOCK UPDATE (STAFF) — PATCH /api/staff/inventory/:id
// Staff can adjust stock during day-to-day operations (receive shipments,
// correct counts). Supports absolute set via `stock` OR relative delta via
// `adjustment`. Mirrors the admin updateInventoryStock logic but is mounted
// on the staff router so no admin token is required.
// ===========================================================================
const updateStaffInventoryStock = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { stock, adjustment } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    if (stock !== undefined) {
      if (typeof stock !== "number" || stock < 0) {
        return res.status(400).json({ message: "Stock must be a non-negative number" });
      }
      product.stock = stock;
    } else if (adjustment !== undefined) {
      if (typeof adjustment !== "number") {
        return res.status(400).json({ message: "Adjustment must be a number" });
      }
      const newStock = product.stock + adjustment;
      if (newStock < 0) {
        return res.status(400).json({
          message: `Adjustment would result in negative stock (${newStock})`,
        });
      }
      product.stock = newStock;
    } else {
      return res.status(400).json({ message: "Provide either stock (absolute) or adjustment (delta)" });
    }

    // Sync status/availability flags
    if (product.stock === 0) {
      product.status = "Out of Stock";
      product.available = false;
    } else if (product.status === "Out of Stock") {
      product.status = "Active";
      product.available = true;
    }
    await product.save();

    res.json({
      message: "Inventory updated successfully",
      product: {
        _id: product._id,
        name: product.name,
        stock: product.stock,
        status: product.status,
        available: product.available,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ALL ORDERS (READ-ONLY, STAFF) — GET /api/staff/orders/all
// Full historical order list — includes delivered and cancelled orders.
// Staff see the same fields as the admin view but cannot mutate order status
// from this endpoint. Supports optional ?status= filter.
// ===========================================================================
const getStaffAllOrders = async (req, res, next) => {
  try {
    const { status } = req.query;

    const ALLOWED_STATUSES = ["Order Placed", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled"];
    const filter = {};
    if (status && ALLOWED_STATUSES.includes(status)) {
      filter.orderStatus = status;
    }

    const orders = await Order.find(filter)
      .populate("userId", "_id name email phone")
      .sort({ createdAt: -1 });

    const OrderItem = require("../models/OrderItem");
    const formattedOrders = await Promise.all(
      orders.map(async (order) => {
        const items = await OrderItem.find({ orderId: order._id });
        return {
          _id: order._id,
          userId: order.userId,
          totalAmount: order.totalAmount,
          shippingAddress: order.shippingAddress,
          phone: order.phone,
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          trackingNumber: order.trackingNumber || "",
          courier: order.courier || "",
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          items: items.map((item) => ({
            _id: item._id,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            price: item.price,
          })),
        };
      })
    );

    res.json({ orders: formattedOrders });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ALL RENTALS (READ-ONLY, STAFF) — GET /api/staff/rentals/all
// Full rental record list across all statuses. Supports optional ?status=
// filter. Staff can read but cannot create or cancel rentals from here.
// ===========================================================================
const getStaffAllRentals = async (req, res, next) => {
  try {
    const ALLOWED_RENTAL_STATUSES = ["Pending", "Approved", "Active", "Returned", "Overdue", "Cancelled"];
    const { status, customerId, productId } = req.query;

    const filter = {};
    if (status && ALLOWED_RENTAL_STATUSES.includes(status)) {
      filter.status = status;
    }
    if (customerId && isValidId(customerId)) {
      filter.customerId = customerId;
    }
    if (productId && isValidId(productId)) {
      filter.productId = productId;
    }

    const rentals = await Rental.find(filter)
      .populate("customerId", "_id name email phone")
      .populate("productId", "_id name price images")
      .sort({ createdAt: -1 });

    res.json({ rentals });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ALL CUSTOMERS (READ-ONLY, STAFF) — GET /api/staff/customers
// Paginated customer list for staff who need broader access than the targeted
// lookupCustomer search (e.g. browsing for delivery queries, bulk checks).
// Supports ?page= and ?limit= query params (default: page 1, limit 20).
// Password is never included.
// ===========================================================================
const getStaffAllCustomers = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [customers, total] = await Promise.all([
      User.find({ role: "customer" })
        .select("_id name email phone address isActive createdAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments({ role: "customer" }),
    ]);

    res.json({
      customers,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// ALL PRODUCT REVIEWS (READ-ONLY, STAFF) — GET /api/staff/reviews
// Returns all reviews including Pending/Rejected — staff can view the full
// moderation queue but cannot approve/reject/delete from this endpoint.
// Supports optional ?status= and ?productId= filters.
// ===========================================================================
const getStaffAllReviews = async (req, res, next) => {
  try {
    const Review = require("../models/Review");
    const ALLOWED_REVIEW_STATUSES = ["Pending", "Approved", "Rejected"];
    const { status, productId } = req.query;

    const filter = {};
    if (status && ALLOWED_REVIEW_STATUSES.includes(status)) {
      filter.status = status;
    }
    if (productId && isValidId(productId)) {
      filter.productId = productId;
    }

    const reviews = await Review.find(filter)
      .populate("customerId", "_id name email")
      .populate("productId", "_id name images")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// APP REVIEWS (READ-ONLY, STAFF) — GET /api/staff/app-reviews
// Returns all in-app star ratings. Staff can view but cannot delete.
// ===========================================================================
const getStaffAppReviews = async (req, res, next) => {
  try {
    const AppReview = require("../models/AppReview");
    const reviews = await AppReview.find()
      .populate("customerId", "_id name email")
      .sort({ createdAt: -1 });

    res.json({ reviews });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// REFERRALS (READ-ONLY, STAFF) — GET /api/staff/referrals
// Returns the referral list so staff can answer customer queries about referral
// status. Blocked/invalid attempts are included for transparency.
// Supports optional ?status= filter.
// ===========================================================================
const getStaffReferrals = async (req, res, next) => {
  try {
    const Referral = require("../models/Referral");
    const { status } = req.query;
    const filter = status ? { status } : {};

    const referrals = await Referral.find(filter)
      .populate("referrerId", "name email referralCode")
      .populate("referredId", "name email")
      .sort({ createdAt: -1 });

    res.json({ referrals });
  } catch (err) {
    next(err);
  }
};

module.exports = {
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
};
