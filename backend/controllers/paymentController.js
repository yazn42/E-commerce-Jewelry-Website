const mongoose = require("mongoose");
const crypto = require("crypto");
const Payment = require("../models/Payment");
const Order = require("../models/Order");
const { createNotification } = require("../utils/notificationHelper");

/**
 * Generate a unique transaction ID for the dummy payment.
 * Format: TXN-<timestamp>-<8 random hex chars>
 */
const generateTransactionId = () => {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TXN-${ts}-${rand}`;
};

// @route   POST /api/payments/dummy-pay
// @desc    Simulate payment for a placed order (DUMMY - no real gateway)
// @access  Private (Customer only)
const dummyPay = async (req, res, next) => {
  let orderClaimed = false;
  let existingOrder = null;
  let orderId = null;
  try {
    const customerId = req.user._id; // ALWAYS from token — never trust client input
    const { orderId: reqOrderId, simulateFailure } = req.body;
    orderId = reqOrderId;

    // 1. Validate orderId presence and format
    if (!orderId) {
      return res.status(400).json({ message: "orderId is required" });
    }
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid orderId" });
    }

    // 2. Fetch the order — enforce ownership so one customer can't pay for another's order.
    //    This read is used solely to produce the correct diagnostic error codes (404/400).
    //    The atomic claim below (step 5) is the actual concurrency guard.
    existingOrder = await Order.findOne({ _id: orderId, userId: customerId });
    if (!existingOrder) {
      return res
        .status(404)
        .json({ message: "Order not found or does not belong to you" });
    }

    // 3. Reject already-paid orders.
    if (existingOrder.paymentStatus === "Paid") {
      return res
        .status(400)
        .json({ message: "This order has already been paid" });
    }

    // 4. Reject cancelled orders — payment is not possible.
    if (existingOrder.orderStatus === "Cancelled") {
      return res
        .status(400)
        .json({ message: "Cannot pay for a cancelled order" });
    }

    const transactionId = generateTransactionId();
    const shouldFail = simulateFailure === true;
    const paidAt = shouldFail ? null : new Date();

    // 5. Atomically claim and update the order for payment processing.
    //    Allowed paymentStatus values per Order schema enum: "Unpaid", "Paid", "Failed".
    //    We do NOT set paymentStatus to "Processing" because that violates the schema enum.
    //    Instead, we match the exact current transactionId (or null) and eligible
    //    statuses ("Unpaid" or "Failed"), transitioning atomically to "Paid" (on success)
    //    or "Failed" (on simulated failure).
    //    If concurrent requests pass checks 2-4 simultaneously, only the first
    //    findOneAndUpdate wins; subsequent concurrent requests get null and receive 409.
    const prevTxnId = existingOrder.transactionId || null;
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        userId: customerId,
        orderStatus: { $ne: "Cancelled" },
        paymentStatus: { $in: ["Unpaid", "Failed"] },
        transactionId: prevTxnId,
      },
      {
        $set: {
          paymentStatus: shouldFail ? "Failed" : "Paid",
          paymentMethod: shouldFail ? null : "DUMMY",
          transactionId,
          paidAt,
        },
      },
      { new: true, runValidators: true }
    );

    if (!order) {
      // The only remaining reason for null is a concurrent payment in-flight or already completed.
      return res.status(409).json({
        message: "Payment is already completed or currently being processed",
      });
    }

    orderClaimed = true;

    // 6. Simulate failure if requested (backend-controlled flag for testing)
    if (shouldFail) {
      // Create a failed Payment record
      const payment = await Payment.create({
        orderId: order._id,
        customerId,
        amount: order.totalAmount,
        paymentMethod: "DUMMY",
        status: "Failed",
        transactionId,
        failureReason: "Simulated payment failure",
        paidAt: null,
      });

      return res.status(402).json({
        message: "Payment failed (simulated)",
        payment: {
          _id: payment._id,
          orderId: payment.orderId,
          customerId: payment.customerId,
          amount: payment.amount,
          paymentMethod: payment.paymentMethod,
          status: payment.status,
          transactionId: payment.transactionId,
          failureReason: payment.failureReason,
          paidAt: payment.paidAt,
          createdAt: payment.createdAt,
        },
      });
    }

    // 7. Successful payment path
    const payment = await Payment.create({
      orderId: order._id,
      customerId,
      amount: order.totalAmount,
      paymentMethod: "DUMMY",
      status: "Success",
      transactionId,
      failureReason: null,
      paidAt,
    });

    await createNotification({
      recipient: customerId,
      title: "Payment successful",
      message: `Payment for order #${order._id} was completed successfully.`,
    });

    res.status(200).json({
      message: "Payment successful",
      payment: {
        _id: payment._id,
        orderId: payment.orderId,
        customerId: payment.customerId,
        amount: payment.amount,
        paymentMethod: payment.paymentMethod,
        status: payment.status,
        transactionId: payment.transactionId,
        failureReason: payment.failureReason,
        paidAt: payment.paidAt,
        createdAt: payment.createdAt,
      },
    });
  } catch (err) {
    if (orderClaimed && existingOrder && orderId) {
      try {
        await Order.findByIdAndUpdate(orderId, {
          $set: {
            paymentStatus: existingOrder.paymentStatus,
            paymentMethod: existingOrder.paymentMethod,
            transactionId: existingOrder.transactionId,
            paidAt: existingOrder.paidAt,
          },
        });
      } catch (rollbackErr) {
        // Rollback failure does not mask the original error
      }
    }
    next(err);
  }
};

// @route   GET /api/payments/my-payments
// @desc    Get all payments made by the authenticated customer
// @access  Private (Customer only)
const getMyPayments = async (req, res, next) => {
  try {
    const customerId = req.user._id;

    const payments = await Payment.find({ customerId })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ payments });
  } catch (err) {
    next(err);
  }
};

// @route   GET /api/payments/order/:orderId
// @desc    Get payment record for a specific order (customer must own the order)
// @access  Private (Customer only)
const getPaymentByOrder = async (req, res, next) => {
  try {
    const customerId = req.user._id;
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ message: "Invalid orderId" });
    }

    // Verify ownership via the order
    const existingOrder = await Order.findOne({
      _id: orderId,
      userId: customerId,
    });
    if (!existingOrder) {
      return res
        .status(404)
        .json({ message: "Order not found or does not belong to you" });
    }

    const payment = await Payment.findOne({ orderId }).lean();
    if (!payment) {
      return res
        .status(404)
        .json({ message: "No payment record found for this order" });
    }

    res.json({ payment });
  } catch (err) {
    next(err);
  }
};

// @route   GET /api/payments (Admin/Superadmin)
// @desc    Get all payment records
// @access  Private (Admin / Superadmin only)
const getAllPayments = async (req, res, next) => {
  try {
    const payments = await Payment.find()
      .sort({ createdAt: -1 })
      .populate("orderId", "orderStatus totalAmount")
      .populate("customerId", "name email")
      .lean();

    res.json({ payments });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  dummyPay,
  getMyPayments,
  getPaymentByOrder,
  getAllPayments,
};
