const mongoose = require("mongoose");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const Cart = require("../models/Cart");
const CartItem = require("../models/CartItem");
const Product = require("../models/Product");
const User = require("../models/User");
const Referral = require("../models/Referral");
const { getSettings } = require("./referralController");
const Coupon = require("../models/Coupon");
const { createNotification, notifyStaffAndAdmins } = require("../utils/notificationHelper");
const { executeOrderCancellation } = require("../utils/cancellationHelper");

// @route   POST /api/orders
// @desc    Checkout customer's cart and create order
// @access  Private (Customer only)
const createOrder = async (req, res, next) => {
  let session = null;
  let useTransaction = false;
  let createdOrderId = null;
  const deductedItems = [];
  let couponReserved = false;
  let pointsDeducted = 0;
  let referral = null;
  let couponCode = "";

  try {
    // 1. Fetch authenticated user
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // 2. Find customer's cart first
    const cart = await Cart.findOne({ userId: req.user._id });
    if (!cart) {
      return res.status(400).json({ message: "Cart is empty" });
    }

    // 3. Find all cart items
    const cartItems = await CartItem.find({ cartId: cart._id });
    if (!cartItems || cartItems.length === 0) {
      return res.status(400).json({ message: "Cart is empty" });
    }

    // 4. Resolve and validate shipping address
    const inputAddress = req.body.shippingAddress || {};
    const shippingAddress = {
      street: (inputAddress.street || user.address?.street || "").trim(),
      city: (inputAddress.city || user.address?.city || "").trim(),
      state: (inputAddress.state || user.address?.state || "").trim(),
      pincode: (inputAddress.pincode || user.address?.pincode || "").trim(),
    };

    if (!shippingAddress.street || !shippingAddress.city || !shippingAddress.state || !shippingAddress.pincode) {
      return res.status(400).json({
        message: "Complete delivery address (street, city, state, pincode) is required for checkout",
      });
    }

    const phone = String(req.body.phone || user.phone || "").trim();
    if (!phone) {
      return res.status(400).json({ message: "Phone number is required for checkout" });
    }

    // 5. Re-fetch and strictly validate every product before making any DB mutations
    const validatedItems = [];
    let totalAmount = 0;
    referral = null;
    let referralDiscount = 0;
    couponCode = "";
    let couponDiscount = 0;

    for (const item of cartItems) {
      const product = await Product.findById(item.productId);
      if (!product) {
        return res.status(400).json({ message: "One or more products in your cart no longer exist" });
      }

      if (product.available === false) {
        return res.status(400).json({ message: `Product "${product.name}" is currently unavailable` });
      }

      if (product.stock <= 0 || product.status === "Out of Stock") {
        return res.status(400).json({ message: `Product "${product.name}" is out of stock` });
      }

      if (product.stock < item.quantity) {
        return res.status(400).json({
          message: `Insufficient stock for product "${product.name}". Requested: ${item.quantity}, Available: ${product.stock}`,
        });
      }

      // Backend price calculation — ignore any client price or totalAmount
      const currentPrice = product.price;
      const subtotal = currentPrice * item.quantity;
      totalAmount += subtotal;

      validatedItems.push({
        product,
        quantity: item.quantity,
        price: currentPrice,
        productName: product.name,
      });
    }

    const originalAmount = totalAmount;
    if (req.body.couponCode) {
      couponCode = String(req.body.couponCode).trim().toUpperCase();
      const coupon = await Coupon.findOne({ code: couponCode, isActive: true });
      const now = new Date();
      if (!coupon || now < coupon.validFrom || (coupon.validUntil && now > coupon.validUntil) || (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) || totalAmount < coupon.minOrderAmount) {
        return res.status(400).json({ message: "Coupon is invalid, expired, exhausted, or does not meet the order minimum" });
      }
      const customerId = user._id;
      couponDiscount = coupon.discountType === "percentage" ? totalAmount * coupon.discountValue / 100 : coupon.discountValue;
      if (coupon.maxDiscount !== null) couponDiscount = Math.min(couponDiscount, coupon.maxDiscount);
      couponDiscount = Math.min(Math.round(couponDiscount * 100) / 100, totalAmount);
      totalAmount -= couponDiscount;
      // Reserve the coupon at order creation; failed checkout rollback below restores it.
      const reservedCoupon = await Coupon.findOneAndUpdate(
        {
          _id: coupon._id,
          isActive: true,
          validFrom: { $lte: now },
          $and: [
            { $or: [{ validUntil: null }, { validUntil: { $gte: now } }] },
            { $or: [{ usageLimit: null }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }] },
            { usedBy: { $ne: customerId } },
            { minOrderAmount: { $lte: originalAmount } },
          ],
        },
        { $inc: { usedCount: 1 }, $addToSet: { usedBy: customerId } }, { new: true }
      );
      if (!reservedCoupon) return res.status(400).json({ message: "Coupon is invalid, expired, exhausted, or already used" });
      couponReserved = true;
    }
    const hasPreviousOrder = await Order.exists({ userId: user._id, orderStatus: { $ne: "Cancelled" } });
    referral = await Referral.findOne({ referredId: user._id, status: "Pending", firstOrderId: null });
    const referralSettings = await getSettings();
    if (referral && !hasPreviousOrder && referralSettings.enabled && totalAmount >= referralSettings.minimumOrderAmount) {
      referralDiscount = referralSettings.refereeDiscountType === "percentage" ? Math.round((totalAmount * referralSettings.refereeDiscountValue / 100) * 100) / 100: referralSettings.refereeDiscountValue;
      referralDiscount = Math.min(referralDiscount, totalAmount);
      totalAmount -= referralDiscount;
    } else referral = null;

    let pointsToRedeem = 0;
    let rewardPointsRedeemed = 0;
    let rewardPointsDiscount = 0;

    if (req.body.pointsToRedeem !== undefined) {
      if (
        typeof req.body.pointsToRedeem !== "number" ||
        !Number.isInteger(req.body.pointsToRedeem) ||
        req.body.pointsToRedeem < 0 ||
        isNaN(req.body.pointsToRedeem)
      ) {
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({ message: "pointsToRedeem must be a non-negative integer" });
      }
      pointsToRedeem = req.body.pointsToRedeem;
    }

    if (pointsToRedeem > 0) {
      if (pointsToRedeem > user.rewardPoints) {
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({ message: "Insufficient reward points balance" });
      }

      if (!referralSettings.enabled) {
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({ message: "Referral program is currently disabled" });
      }

      if (referralSettings.minRedemptionPoints > 0 && pointsToRedeem < referralSettings.minRedemptionPoints) {
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({
          message: `Minimum redemption is ${referralSettings.minRedemptionPoints} points`,
        });
      }

      if (referralSettings.maxRedemptionPointsPerOrder > 0 && pointsToRedeem > referralSettings.maxRedemptionPointsPerOrder) {
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({
          message: `Maximum redemption is ${referralSettings.maxRedemptionPointsPerOrder} points per order`,
        });
      }

      const rate = referralSettings.pointConversionRate > 0 ? referralSettings.pointConversionRate : 1;
      const maxDiscountPossible = totalAmount;

      if (maxDiscountPossible <= 0) {
        rewardPointsRedeemed = 0;
        rewardPointsDiscount = 0;
      } else {
        // Determine maximum whole points that can be redeemed without exceeding payable amount
        const maxPointsUsable = Math.floor(Number((maxDiscountPossible / rate).toFixed(6)));
        rewardPointsRedeemed = Math.min(pointsToRedeem, maxPointsUsable);
        rewardPointsDiscount = Math.round(rewardPointsRedeemed * rate * 100) / 100;

        // Strict guard: discount can never exceed payable amount
        if (rewardPointsDiscount > maxDiscountPossible) {
          rewardPointsDiscount = maxDiscountPossible;
        }
      }

      totalAmount = Math.max(0, Math.round((totalAmount - rewardPointsDiscount) * 100) / 100);
    }

    // 6. Check if the MongoDB deployment supports multi-document transactions (replica set / sharded cluster like Atlas)
    const topologyType = mongoose.connection.client?.topology?.description?.type;
    const supportsTransactions =
      topologyType === "ReplicaSetWithPrimary" || topologyType === "Sharded";

    if (supportsTransactions) {
      session = await mongoose.startSession();
      session.startTransaction();
      useTransaction = true;
    }

    const sessionOption = useTransaction ? { session } : {};

    if (rewardPointsRedeemed > 0) {
      const updatedUser = await User.findOneAndUpdate(
        { _id: user._id, rewardPoints: { $gte: rewardPointsRedeemed } },
        { $inc: { rewardPoints: -rewardPointsRedeemed } },
        { new: true, ...sessionOption }
      );
      if (!updatedUser) {
        if (useTransaction && session) {
          await session.abortTransaction();
          session.endSession();
        }
        if (couponReserved) {
          couponReserved = false;
          await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
        }
        return res.status(400).json({ message: "Insufficient reward points balance" });
      }
      pointsDeducted = rewardPointsRedeemed;
    }

    // 7. Create Order document
    let order;
    if (useTransaction) {
      const orderDocs = await Order.create(
        [
          {
            userId: user._id,
            totalAmount,
            shippingAddress,
            phone,
            referralId: referral?._id || null,
            referralDiscount,
            rewardPointsRedeemed,
            rewardPointsDiscount,
            originalAmount,
            couponCode,
            couponDiscount,
            orderStatus: "Order Placed", // Default initial status
          },
        ],
        sessionOption
      );
      order = orderDocs[0];
    } else {
      order = await Order.create({
        userId: user._id,
        totalAmount,
        shippingAddress,
        phone,
        referralId: referral?._id || null,
        referralDiscount,
        rewardPointsRedeemed,
        rewardPointsDiscount,
        originalAmount,
        couponCode,
        couponDiscount,
        orderStatus: "Order Placed",
      });
    }
    createdOrderId = order._id;
    if (referral) {
      referral.firstOrderId = order._id;
      referral.refereeDiscountAmount = referralDiscount;
      await referral.save(sessionOption);
    }

    // 8. Create OrderItem documents (snapshot of product info and price at checkout time)
    const orderItemDocs = validatedItems.map((v) => ({
      orderId: order._id,
      productId: v.product._id,
      productName: v.productName,
      quantity: v.quantity,
      price: v.price,
    }));

    await OrderItem.insertMany(orderItemDocs, sessionOption);

    // 9. Deduct stock for each product
    for (const v of validatedItems) {
        if (useTransaction) {
        const updated = await Product.findOneAndUpdate(
          { _id: v.product._id, stock: { $gte: v.quantity }, available: true },
          { $inc: { stock: -v.quantity } },
          { new: true, session }
        );
        if (!updated) {
          throw new Error(`Insufficient stock for product "${v.productName}" during checkout`);
        }

      } else {
        // Conditional update prevents concurrent checkouts from overselling stock.
        const updated = await Product.findOneAndUpdate(
          { _id: v.product._id, stock: { $gte: v.quantity }, available: true },
          { $inc: { stock: -v.quantity } },
          { new: true }
        );
        if (!updated) {
          throw new Error(`Insufficient stock for product "${v.productName}" during checkout`);
        }
        deductedItems.push(v);
      }
    }

    // 10. Clear cart items
    if (useTransaction) {
      await CartItem.deleteMany({ cartId: cart._id }, { session });
      await session.commitTransaction();
    } else {
      await CartItem.deleteMany({ cartId: cart._id });
    }

    if (session) {
      session.endSession();
    }

    // 11. Fetch created order items for clean response
    const createdItems = await OrderItem.find({ orderId: order._id });

    await createNotification({
      recipient: order.userId,
      title: "Order placed successfully",
      message: `Your order #${order._id} has been placed successfully.`,
    });

    await notifyStaffAndAdmins({
      title: "New order received",
      message: `Order #${order._id} was placed for ₹${order.totalAmount}.`,
    });

    res.status(201).json({
      order: {
        _id: order._id,
        userId: order.userId,
        totalAmount: order.totalAmount,
        originalAmount: order.originalAmount || order.totalAmount,
        couponCode: order.couponCode,
        couponDiscount: order.couponDiscount,
        referralDiscount: order.referralDiscount,
        rewardPointsRedeemed: order.rewardPointsRedeemed,
        rewardPointsDiscount: order.rewardPointsDiscount,
        deliveredAt: order.deliveredAt,
        shippingAddress: order.shippingAddress,
        phone: order.phone,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        transactionId: order.transactionId,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        items: createdItems.map((ci) => ({
          _id: ci._id,
          orderId: ci.orderId,
          productId: ci.productId,
          productName: ci.productName,
          quantity: ci.quantity,
          price: ci.price,
          subtotal: ci.quantity * ci.price,
        })),
      },
    });
  } catch (err) {
    if (useTransaction && session) {
      try {
        await session.abortTransaction();
      } catch (abortErr) {
        // Ignore abort error
      }
    }
    if (session) {
      session.endSession();
    }
    // Standalone MongoDB cannot use multi-document transactions. Compensate any
    // completed operations and remove partial order records on failure.
    if (!useTransaction && pointsDeducted > 0) {
      try {
        await User.findByIdAndUpdate(req.user._id, { $inc: { rewardPoints: pointsDeducted } });
      } catch (ptsRollbackErr) {
        console.error(`[CRITICAL] Failed to rollback reward points for user ${req.user._id}:`, ptsRollbackErr.message);
      }
    }
    // Coupon was reserved outside the transaction at order initialization;
    // release reservation on any checkout abort/failure to prevent leaks.
    if (couponReserved) {
      couponReserved = false;
      try {
        await Coupon.findOneAndUpdate({ code: couponCode, usedBy: req.user._id, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 }, $pull: { usedBy: req.user._id } });
      } catch (couponRollbackErr) {
        console.error(`[CRITICAL] Failed to rollback coupon usedCount for "${couponCode}":`, couponRollbackErr.message);
      }
    }
    // Compensate any successfully deducted product stocks on standalone MongoDB
    if (!useTransaction && deductedItems.length > 0) {
      for (const item of deductedItems) {
        try {
          await Product.findByIdAndUpdate(item.product._id, {
            $inc: { stock: item.quantity },
          });
        } catch (stockRollbackErr) {
          console.error(
            `[CRITICAL] Failed to rollback stock for product ${item.product._id}:`,
            stockRollbackErr.message
          );
        }
      }
      deductedItems.length = 0;
    }
    // Restore referral firstOrderId if it was linked to the failed order on standalone MongoDB
    if (!useTransaction && referral && createdOrderId) {
      try {
        await Referral.findOneAndUpdate(
          { _id: referral._id, firstOrderId: createdOrderId },
          { $set: { firstOrderId: null, refereeDiscountAmount: 0 } }
        );
      } catch (refRollbackErr) {
        console.error(
          `[CRITICAL] Failed to rollback referral ${referral._id}:`,
          refRollbackErr.message
        );
      }
    }
    if (!useTransaction && createdOrderId) {
      await OrderItem.deleteMany({ orderId: createdOrderId });
      await Order.findByIdAndDelete(createdOrderId);
    }
    next(err);
  }
};

// @route   GET /api/orders
// @desc    Get authenticated customer's own order history
// @access  Private (Customer only)
const getMyOrders = async (req, res, next) => {
  try {
    // Identity strictly from req.user._id, ignoring any client-provided userId
    const orders = await Order.find({ userId: req.user._id }).sort({ createdAt: -1 }).lean();
    const orderIds = orders.map((o) => o._id);
    const allItems = await OrderItem.find({ orderId: { $in: orderIds } }).lean();

    const itemsByOrderId = {};
    for (const item of allItems) {
      const oid = item.orderId.toString();
      if (!itemsByOrderId[oid]) itemsByOrderId[oid] = [];
      itemsByOrderId[oid].push({
        _id: item._id,
        orderId: item.orderId,
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        price: item.price,
        subtotal: item.quantity * item.price,
      });
    }

    const formattedOrders = orders.map((order) => ({
      _id: order._id,
      userId: order.userId,
      totalAmount: order.totalAmount,
      originalAmount: order.originalAmount || order.totalAmount,
      couponCode: order.couponCode,
      couponDiscount: order.couponDiscount,
      referralDiscount: order.referralDiscount,
      courier: order.courier,
      trackingNumber: order.trackingNumber,
      deliveredAt: order.deliveredAt,
      shippingAddress: order.shippingAddress,
      phone: order.phone,
      orderStatus: order.orderStatus,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      items: itemsByOrderId[order._id.toString()] || [],
    }));

    res.json({ orders: formattedOrders });
  } catch (err) {
    next(err);
  }
};

// @route   GET /api/orders/:id
// @desc    Get details of a single order owned by authenticated customer
// @access  Private (Customer only)
const getOrderById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    // Combined query enforcing server-side customer ownership
    const order = await Order.findOne({
      _id: id,
      userId: req.user._id,
    });

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const items = await OrderItem.find({ orderId: order._id });

    res.json({
      order: {
        _id: order._id,
        userId: order.userId,
        totalAmount: order.totalAmount,
        originalAmount: order.originalAmount || order.totalAmount,
        couponCode: order.couponCode,
        couponDiscount: order.couponDiscount,
        referralDiscount: order.referralDiscount,
        courier: order.courier,
        trackingNumber: order.trackingNumber,
        deliveredAt: order.deliveredAt,
        shippingAddress: order.shippingAddress,
        phone: order.phone,
        orderStatus: order.orderStatus,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        items: items.map((item) => ({
          _id: item._id,
          orderId: item.orderId,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          price: item.price,
          subtotal: item.quantity * item.price,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
};

// @route   PATCH /api/orders/:id/cancel
// @desc    Cancel an order placed by authenticated customer
// @access  Private (Customer only)
const cancelMyOrder = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    // 1. Fetch order enforcing customer ownership
    const existingOrder = await Order.findOne({
      _id: id,
      userId: req.user._id,
    });

    if (!existingOrder) {
      return res.status(404).json({ message: "Order not found" });
    }

    // 2. Validate cancellation eligibility
    if (existingOrder.orderStatus === "Cancelled") {
      if (existingOrder.cancellationState?.requiresManualReview) {
        return res.status(400).json({
          message: "This order has already been cancelled and requires manual review",
        });
      }

      // Check if cancellation had incomplete side effects requiring recovery
      if (
        !existingOrder.cancellationState?.stockRestored ||
        (existingOrder.couponCode && !existingOrder.cancellationState?.couponReversed) ||
        (existingOrder.referralId && !existingOrder.cancellationState?.referralCancelled) ||
        (existingOrder.rewardPointsRedeemed > 0 && !existingOrder.cancellationState?.rewardPointsRestored)
      ) {
        await executeOrderCancellation(existingOrder);
        const updated = await Order.findById(id);
        const items = await OrderItem.find({ orderId: id });
        return res.status(200).json({
          message: "Order cancellation recovered successfully",
          order: {
            _id: updated._id,
            userId: updated.userId,
            totalAmount: updated.totalAmount,
            originalAmount: updated.originalAmount || updated.totalAmount,
            couponCode: updated.couponCode,
            couponDiscount: updated.couponDiscount,
            referralDiscount: updated.referralDiscount,
            rewardPointsRedeemed: updated.rewardPointsRedeemed,
            rewardPointsDiscount: updated.rewardPointsDiscount,
            courier: updated.courier,
            trackingNumber: updated.trackingNumber,
            deliveredAt: updated.deliveredAt,
            shippingAddress: updated.shippingAddress,
            phone: updated.phone,
            orderStatus: updated.orderStatus,
            paymentStatus: updated.paymentStatus,
            paymentMethod: updated.paymentMethod,
            transactionId: updated.transactionId,
            cancelledAt: updated.cancelledAt,
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
            items: items.map((ci) => ({
              _id: ci._id,
              orderId: ci.orderId,
              productId: ci.productId,
              productName: ci.productName,
              quantity: ci.quantity,
              price: ci.price,
              subtotal: ci.quantity * ci.price,
            })),
          },
        });
      }
      return res.status(400).json({ message: "This order has already been cancelled" });
    }

    if (existingOrder.orderStatus === "Shipped") {
      return res.status(400).json({
        message: "Cannot cancel order with status 'Shipped'. Dispatched orders cannot be cancelled.",
      });
    }

    if (existingOrder.orderStatus === "Delivered") {
      return res.status(400).json({
        message: "Cannot cancel order with status 'Delivered'.",
      });
    }

    // Business rule: Customers can cancel orders in "Order Placed" or "Confirmed".
    // "Processing" orders are being actively fulfilled/packed by staff and cannot be cancelled by customer self-service.
    if (existingOrder.orderStatus === "Processing") {
      return res.status(400).json({
        message: "Cannot cancel order with status 'Processing'. Orders in processing or later cannot be cancelled.",
      });
    }

    const eligibleCustomerStatuses = ["Order Placed", "Confirmed"];
    if (!eligibleCustomerStatuses.includes(existingOrder.orderStatus)) {
      return res.status(400).json({
        message: `Cannot cancel order with status "${existingOrder.orderStatus}".`,
      });
    }

    // 3. Atomic conditional state transition: Only ONE concurrent request can transition from eligible status to Cancelled
    const order = await Order.findOneAndUpdate(
      {
        _id: id,
        userId: req.user._id,
        orderStatus: { $in: eligibleCustomerStatuses },
      },
      {
        $set: {
          orderStatus: "Cancelled",
          cancelledAt: new Date(),
        },
      },
      { new: true }
    );

    if (!order) {
      return res.status(409).json({
        message: "Order cancellation conflict: order was already cancelled or updated by another request",
      });
    }

    // 4. Idempotently execute cancellation side effects
    await executeOrderCancellation(order);

    const refreshedOrder = await Order.findById(order._id);
    const items = await OrderItem.find({ orderId: order._id });

    const responsePayload = {
      message: "Order cancelled successfully",
      order: {
        _id: refreshedOrder._id,
        userId: refreshedOrder.userId,
        totalAmount: refreshedOrder.totalAmount,
        originalAmount: refreshedOrder.originalAmount || refreshedOrder.totalAmount,
        couponCode: refreshedOrder.couponCode,
        couponDiscount: refreshedOrder.couponDiscount,
        referralDiscount: refreshedOrder.referralDiscount,
        rewardPointsRedeemed: refreshedOrder.rewardPointsRedeemed,
        rewardPointsDiscount: refreshedOrder.rewardPointsDiscount,
        courier: refreshedOrder.courier,
        trackingNumber: refreshedOrder.trackingNumber,
        deliveredAt: refreshedOrder.deliveredAt,
        shippingAddress: refreshedOrder.shippingAddress,
        phone: refreshedOrder.phone,
        orderStatus: refreshedOrder.orderStatus,
        paymentStatus: refreshedOrder.paymentStatus,
        paymentMethod: refreshedOrder.paymentMethod,
        transactionId: refreshedOrder.transactionId,
        cancelledAt: refreshedOrder.cancelledAt,
        createdAt: refreshedOrder.createdAt,
        updatedAt: refreshedOrder.updatedAt,
        items: items.map((ci) => ({
          _id: ci._id,
          orderId: ci.orderId,
          productId: ci.productId,
          productName: ci.productName,
          quantity: ci.quantity,
          price: ci.price,
          subtotal: ci.quantity * ci.price,
        })),
      },
    };

    if (refreshedOrder.paymentStatus === "Paid") {
      responsePayload.refundNote =
        "Prepaid order cancelled. Refund processing requires administrative review.";
    }

    res.status(200).json(responsePayload);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createOrder,
  getMyOrders,
  getOrderById,
  cancelMyOrder,
};
