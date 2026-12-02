const mongoose = require("mongoose");
const Product = require("../models/Product");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const Coupon = require("../models/Coupon");
const Referral = require("../models/Referral");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { createNotification } = require("./notificationHelper");

let recoveryIntervalTimer = null;
let isRecoveryRunning = false;

const isUnknownCommitError = (err) => {
  if (!err) return false;
  if (typeof err.hasErrorLabel === "function") {
    return err.hasErrorLabel("UnknownTransactionCommitResult");
  }
  if (Array.isArray(err.errorLabels)) {
    return err.errorLabels.includes("UnknownTransactionCommitResult");
  }
  return false;
};

// Retry commit according to MongoDB specification
const commitWithRetry = async (session, maxRetries = 3) => {
  let attempts = 0;
  while (true) {
    try {
      await session.commitTransaction();
      break;
    } catch (err) {
      if (attempts < maxRetries && isUnknownCommitError(err)) {
        attempts++;
        continue;
      }
      throw err;
    }
  }
};

const getSupportsTransactions = () => {
  const topologyType = mongoose.connection.client?.topology?.description?.type;
  return topologyType === "ReplicaSetWithPrimary" || topologyType === "Sharded";
};

/**
 * Idempotently executes cancellation side effects for an order:
 * 1. Restores inventory for each OrderItem with atomic operation markers preventing double-restoration.
 *    Missing products are explicitly recorded as discrepancies requiring manual review.
 * 2. Reverses coupon usage with per-order tracking preventing double-decrement.
 *    Missing or exhausted coupons are flagged as discrepancies rather than silently marked complete.
 * 3. Reverses referral reward points atomically using User.creditedReferrals and cancels the referral.
 * 4. Dispatches customer notification safely after database persistence, with duplication check.
 *
 * Supports both MongoDB replica set transactions and standalone durable operation protocols.
 * Supports worker lease fencing via options.leaseToken.
 *
 * @param {Object} order - The Order mongoose document or plain object.
 * @param {Object} [options]
 * @param {string} [options.leaseToken] - Optional worker lease token for fencing checks.
 */
const executeOrderCancellation = async (order, options = {}) => {
  if (!order || !order._id) return;

  const orderId = order._id;
  const { leaseToken = null } = options;

  // Ensure we have current cancellationState
  let orderDoc = order;
  if (!orderDoc.cancellationState || !orderDoc.cancellationState.restoredItems) {
    orderDoc = (await Order.findById(orderId)) || order;
  }

  const getOrderFilter = () => {
    const filter = { _id: orderId };
    if (leaseToken) {
      filter["cancellationState.recoveryLeaseToken"] = leaseToken;
      filter["cancellationState.recoveringUntil"] = { $gt: new Date() };
    }
    return filter;
  };

  const verifyLeaseOwnership = async () => {
    if (leaseToken) {
      const isOwner = await Order.exists(getOrderFilter());
      if (!isOwner) {
        throw new Error(`Worker lease expired or lost for order ${orderId}; aborting cancellation execution.`);
      }
    }
  };

  const updateOrderSafely = async (updateDoc, customSessionOpt = sessionOpt) => {
    const filter = getOrderFilter();
    const result = await Order.updateOne(filter, updateDoc, customSessionOpt);
    if (leaseToken && result.matchedCount === 0) {
      throw new Error(`Worker lease expired or lost for order ${orderId}; aborting cancellation execution.`);
    }
    return result;
  };

  // Lease fencing check: If invoked by a background recovery worker with a leaseToken,
  // verify lease ownership before proceeding.
  await verifyLeaseOwnership();

  const supportsTransactions = getSupportsTransactions();
  let session = null;
  let useTransaction = false;

  if (supportsTransactions) {
    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTransaction = true;
    } catch {
      if (session) {
        try { await session.endSession(); } catch {}
        session = null;
      }
      useTransaction = false;
    }
  }

  const sessionOpt = useTransaction && session ? { session } : {};

  try {
    // 1. Inventory restoration
    const isStockRestored = Boolean(orderDoc.cancellationState?.stockRestored);
    const requiresManualReview = Boolean(orderDoc.cancellationState?.requiresManualReview);

    if (!isStockRestored) {
      const items = await OrderItem.find({ orderId }).session(sessionOpt.session || null);
      const alreadyRestored = new Set(
        (orderDoc.cancellationState?.restoredItems || []).map((id) => id.toString())
      );
      const alreadyUnrestored = new Set(
        (orderDoc.cancellationState?.unrestoredItems || []).map((id) => id.toString())
      );

      let foundMissingProduct = false;

      for (const item of items) {
        const itemIdStr = item._id.toString();
        if (alreadyRestored.has(itemIdStr) || alreadyUnrestored.has(itemIdStr)) {
          continue;
        }

        await verifyLeaseOwnership();

        const productExists = await Product.findById(item.productId).session(sessionOpt.session || null);
        if (!productExists) {
          console.warn(`[Cancellation] Missing product ${item.productId} for order item ${item._id} on order ${orderId}. Flagging for manual review.`);
          foundMissingProduct = true;

          // Record discrepancy and unrestoredItem on Order without marking isRestored: true on OrderItem
          await updateOrderSafely(
            {
              $addToSet: { "cancellationState.unrestoredItems": item._id },
              $set: { "cancellationState.requiresManualReview": true },
              $push: {
                "cancellationState.discrepancies": {
                  type: "missing_product",
                  itemId: item._id,
                  productId: item.productId,
                  message: `Product ${item.productId} not found; physical stock could not be restored.`,
                  recordedAt: new Date(),
                },
              },
            },
            sessionOpt
          );
          alreadyUnrestored.add(itemIdStr);
          continue;
        }

        // Safe durable restoration on existing product:
        const restoredProduct = await Product.findOneAndUpdate(
          {
            _id: item.productId,
            restoredOrderItems: { $ne: item._id },
          },
          {
            $inc: { stock: item.quantity },
            $addToSet: { restoredOrderItems: item._id },
          },
          { new: true, ...sessionOpt }
        );

        if (
          restoredProduct &&
          restoredProduct.status === "Out of Stock" &&
          restoredProduct.stock > 0
        ) {
          await Product.findByIdAndUpdate(
            item.productId,
            { $set: { status: "Active", available: true } },
            sessionOpt
          );
        }

        // Mark successfully restored item on OrderItem and Order
        await OrderItem.updateOne(
          { _id: item._id },
          { $set: { isRestored: true } },
          sessionOpt
        );

        await updateOrderSafely(
          { $addToSet: { "cancellationState.restoredItems": item._id } },
          sessionOpt
        );
        alreadyRestored.add(itemIdStr);
      }

      // Mark stockRestored only if all items were successfully restored without missing-product discrepancies
      if (!foundMissingProduct && alreadyUnrestored.size === 0) {
        await updateOrderSafely(
          { $set: { "cancellationState.stockRestored": true } },
          sessionOpt
        );
      }
    }

    // 2. Coupon usage restoration
    const isCouponReversed = Boolean(orderDoc.cancellationState?.couponReversed);
    if (!isCouponReversed) {
      await verifyLeaseOwnership();

      if (orderDoc.couponCode) {
        // Check if this order was already recorded in reversedOrders
        const alreadyReversed = await Coupon.exists({
          code: orderDoc.couponCode,
          reversedOrders: orderId,
        }).session(sessionOpt.session || null);

        if (alreadyReversed) {
          await updateOrderSafely(
            { $set: { "cancellationState.couponReversed": true } },
            sessionOpt
          );
        } else {
          const coupon = await Coupon.findOne({ code: orderDoc.couponCode }).session(sessionOpt.session || null);

          if (!coupon) {
            console.warn(`[Cancellation] Coupon ${orderDoc.couponCode} for order ${orderId} not found in database.`);
            await updateOrderSafely(
              {
                $set: { "cancellationState.requiresManualReview": true },
                $push: {
                  "cancellationState.discrepancies": {
                    type: "missing_coupon",
                    couponCode: orderDoc.couponCode,
                    message: `Coupon ${orderDoc.couponCode} was not found; usage count could not be reversed.`,
                    recordedAt: new Date(),
                  },
                },
              },
              sessionOpt
            );
          } else if (coupon.usedCount <= 0) {
            console.warn(`[Cancellation] Coupon ${orderDoc.couponCode} usedCount is 0 for order ${orderId}; cannot decrement.`);
            await updateOrderSafely(
              {
                $set: { "cancellationState.requiresManualReview": true },
                $push: {
                  "cancellationState.discrepancies": {
                    type: "coupon_zero_count",
                    couponCode: orderDoc.couponCode,
                    message: `Coupon ${orderDoc.couponCode} usedCount is already 0; cannot decrement below zero.`,
                    recordedAt: new Date(),
                  },
                },
              },
              sessionOpt
            );
          } else {
            // Atomic update: only decrements and adds to reversedOrders if usedCount > 0 and not yet reversed
            const updatedCoupon = await Coupon.findOneAndUpdate(
              {
                code: orderDoc.couponCode,
                usedCount: { $gt: 0 },
                reversedOrders: { $ne: orderId },
              },
              {
                $inc: { usedCount: -1 },
                $addToSet: { reversedOrders: orderId },
                $pull: { usedBy: orderDoc.userId },
              },
              { new: true, ...sessionOpt }
            );

            if (updatedCoupon) {
              await updateOrderSafely(
                { $set: { "cancellationState.couponReversed": true } },
                sessionOpt
              );
            } else {
              // Verify if concurrent worker completed it
              const confirmed = await Coupon.exists({
                code: orderDoc.couponCode,
                reversedOrders: orderId,
              }).session(sessionOpt.session || null);

              if (confirmed) {
                await updateOrderSafely(
                  { $set: { "cancellationState.couponReversed": true } },
                  sessionOpt
                );
              }
            }
          }
        }
      } else {
        // Order had no coupon code: no reversal required
        await updateOrderSafely(
          { $set: { "cancellationState.couponReversed": true } },
          sessionOpt
        );
      }
    }

    // 3. Referral cancellation & reward points clawback
    const isReferralCancelled = Boolean(orderDoc.cancellationState?.referralCancelled);
    if (!isReferralCancelled) {
      await verifyLeaseOwnership();

      if (orderDoc.referralId) {
        const referral = await Referral.findById(orderDoc.referralId).session(sessionOpt.session || null);

        if (referral) {
          if (referral.referrerRewardPoints > 0) {
            await User.findOneAndUpdate(
              {
                _id: referral.referrerId,
                creditedReferrals: referral._id,
              },
              {
                $inc: { rewardPoints: -referral.referrerRewardPoints },
                $pull: { creditedReferrals: referral._id },
              },
              sessionOpt
            );
          }

          await Referral.findOneAndUpdate(
            {
              _id: referral._id,
              status: { $ne: "Cancelled" },
            },
            {
              $set: { status: "Cancelled" },
            },
            sessionOpt
          );
        }
      }

      await updateOrderSafely(
        { $set: { "cancellationState.referralCancelled": true } },
        sessionOpt
      );
    }

    // 4. Customer reward points restoration
    const isPointsRestored = Boolean(orderDoc.cancellationState?.rewardPointsRestored);
    if (!isPointsRestored) {
      await verifyLeaseOwnership();

      if (orderDoc.rewardPointsRedeemed > 0) {
        // Step A: Atomically credit User only if this orderId has not already been restored
        const userUpdate = await User.findOneAndUpdate(
          {
            _id: orderDoc.userId,
            restoredPointsOrders: { $ne: orderId },
          },
          {
            $inc: { rewardPoints: orderDoc.rewardPointsRedeemed },
            $addToSet: { restoredPointsOrders: orderId },
          },
          { new: true, ...sessionOpt }
        );

        let restorationConfirmed = Boolean(userUpdate);

        if (!restorationConfirmed) {
          // Check if points were already credited to User by a prior interrupted attempt or concurrent worker
          const alreadyRestored = await User.exists({
            _id: orderDoc.userId,
            restoredPointsOrders: orderId,
          }).session(sessionOpt.session || null);

          if (alreadyRestored) {
            restorationConfirmed = true;
          } else {
            // User record is missing or not found — flag order for manual review
            console.warn(`[Cancellation] Customer ${orderDoc.userId} not found for order ${orderId}; reward points could not be restored.`);
            await updateOrderSafely(
              {
                $set: { "cancellationState.requiresManualReview": true },
                $push: {
                  "cancellationState.discrepancies": {
                    type: "missing_user_for_points",
                    userId: orderDoc.userId,
                    message: `Customer ${orderDoc.userId} was not found; ${orderDoc.rewardPointsRedeemed} reward points could not be restored.`,
                    recordedAt: new Date(),
                  },
                },
              },
              sessionOpt
            );
          }
        }

        // Step B: Mark Order restoration complete ONLY if restoration was confirmed
        if (restorationConfirmed) {
          await updateOrderSafely(
            { $set: { "cancellationState.rewardPointsRestored": true } },
            sessionOpt
          );
        }
      } else {
        await updateOrderSafely(
          { $set: { "cancellationState.rewardPointsRestored": true } },
          sessionOpt
        );
      }
    }

    // Final fencing check before committing (if leaseToken provided)
    await verifyLeaseOwnership();

    // If running in a transaction, commit all DB side effects atomically
    if (useTransaction && session) {
      await commitWithRetry(session);
    }
  } catch (err) {
    if (useTransaction && session) {
      try { await session.abortTransaction(); } catch {}
    }
    throw err;
  } finally {
    if (useTransaction && session) {
      try { await session.endSession(); } catch {}
    }
  }

  // 4. In-app customer notification (dispatched outside transaction, safe against aborted transactions)
  await verifyLeaseOwnership();
  const latestOrder = await Order.findOne(getOrderFilter());
  const isNotified = Boolean(latestOrder?.cancellationState?.notified);
  if (!isNotified) {
    const recipientId = orderDoc.userId?._id || orderDoc.userId;
    if (recipientId) {
      const cancellationMessage = `Your order #${orderId} is now Cancelled.`;
      const existingNotif = await Notification.findOne({
        recipient: recipientId,
        message: cancellationMessage,
      });

      if (!existingNotif) {
        await createNotification({
          recipient: recipientId,
          title: "Order status updated",
          message: cancellationMessage,
        });
      }
    }

    await updateOrderSafely(
      { $set: { "cancellationState.notified": true } },
      {}
    );
  }
};

/**
 * Recovers incomplete cancellations without requiring customer retry.
 * Uses atomic distributed leases (recoveringUntil and recoveryLeaseToken) to prevent worker collisions.
 * Excludes irrecoverable orders that have been flagged with requiresManualReview: true.
 *
 * @param {Object} options
 * @param {number} [options.maxOrders=50] - Maximum orders to process per batch.
 * @param {number} [options.leaseMs=30000] - Lease expiration duration in milliseconds.
 * @returns {Promise<Array<{orderId: string, status: string, error?: string}>>}
 */
const recoverIncompleteCancellations = async (options = {}) => {
  const { maxOrders = 50, leaseMs = 30000 } = options;
  const now = new Date();

  const candidateFilter = {
    orderStatus: "Cancelled",
    "cancellationState.requiresManualReview": { $ne: true },
    $and: [
      {
        $or: [
          { "cancellationState.stockRestored": false },
          { couponCode: { $exists: true, $ne: "" }, "cancellationState.couponReversed": false },
          { referralId: { $exists: true, $ne: null }, "cancellationState.referralCancelled": false },
          { rewardPointsRedeemed: { $gt: 0 }, "cancellationState.rewardPointsRestored": false },
        ],
      },
      {
        $or: [
          { "cancellationState.recoveringUntil": null },
          { "cancellationState.recoveringUntil": { $lt: now } },
        ],
      },
    ],
  };

  const candidates = await Order.find(candidateFilter).limit(maxOrders);
  const results = [];

  for (const candidate of candidates) {
    const leaseToken = new mongoose.Types.ObjectId().toString();
    const leaseExpiresAt = new Date(Date.now() + leaseMs);

    // Atomically acquire worker lease with unique token
    const claimedOrder = await Order.findOneAndUpdate(
      {
        _id: candidate._id,
        orderStatus: "Cancelled",
        "cancellationState.requiresManualReview": { $ne: true },
        $or: [
          { "cancellationState.recoveringUntil": null },
          { "cancellationState.recoveringUntil": { $lt: now } },
        ],
      },
      {
        $set: {
          "cancellationState.recoveringUntil": leaseExpiresAt,
          "cancellationState.recoveryLeaseToken": leaseToken,
        },
      },
      { new: true }
    );

    if (!claimedOrder) {
      // Lease claimed by another worker concurrently
      continue;
    }

    try {
      await executeOrderCancellation(claimedOrder, { leaseToken });

      // Conditional release: ONLY clear if this worker still holds the leaseToken
      const releaseResult = await Order.updateOne(
        {
          _id: claimedOrder._id,
          "cancellationState.recoveryLeaseToken": leaseToken,
        },
        {
          $set: {
            "cancellationState.recoveringUntil": null,
            "cancellationState.recoveryLeaseToken": null,
          },
        }
      );

      if (releaseResult.matchedCount > 0) {
        results.push({ orderId: claimedOrder._id.toString(), status: "recovered" });
      } else {
        results.push({ orderId: claimedOrder._id.toString(), status: "lease_lost" });
      }
    } catch (err) {
      console.error(`[CancellationRecovery] Error recovering order ${claimedOrder._id}:`, err.message);

      // Conditional error release: Release lease so it can be retried, but ONLY if we still own it
      await Order.updateOne(
        {
          _id: claimedOrder._id,
          "cancellationState.recoveryLeaseToken": leaseToken,
        },
        {
          $set: {
            "cancellationState.recoveringUntil": null,
            "cancellationState.recoveryLeaseToken": null,
          },
        }
      );
      results.push({ orderId: claimedOrder._id.toString(), status: "failed", error: err.message });
    }
  }

  return results;
};

/**
 * Runs a single recovery pass while preventing overlapping execution in the same process.
 */
const runRecoveryPass = async (options = {}) => {
  if (isRecoveryRunning) {
    return { skipped: true, reason: "Recovery pass already running" };
  }
  isRecoveryRunning = true;
  try {
    const results = await recoverIncompleteCancellations(options);
    return { skipped: false, results };
  } catch (err) {
    console.error("[CancellationRecovery] Single recovery pass failed:", err.message);
    return { skipped: false, error: err.message };
  } finally {
    isRecoveryRunning = false;
  }
};

/**
 * Starts periodic recovery:
 * Runs once asynchronously at startup, and then every intervalMs (default 5 minutes).
 * Unrefs the timer so it does not block process exit or test teardown.
 */
const startPeriodicRecovery = (intervalMs = 5 * 60 * 1000) => {
  stopPeriodicRecovery();

  // Non-blocking initial run
  runRecoveryPass().catch((err) => {
    console.error("[CancellationRecovery] Startup recovery error:", err.message);
  });

  recoveryIntervalTimer = setInterval(() => {
    runRecoveryPass().catch((err) => {
      console.error("[CancellationRecovery] Periodic recovery interval error:", err.message);
    });
  }, intervalMs);

  if (typeof recoveryIntervalTimer.unref === "function") {
    recoveryIntervalTimer.unref();
  }

  return recoveryIntervalTimer;
};

/**
 * Stops periodic recovery timer during graceful shutdown or tests.
 */
const stopPeriodicRecovery = () => {
  if (recoveryIntervalTimer) {
    clearInterval(recoveryIntervalTimer);
    recoveryIntervalTimer = null;
  }
};

module.exports = {
  executeOrderCancellation,
  recoverIncompleteCancellations,
  runRecoveryPass,
  startPeriodicRecovery,
  stopPeriodicRecovery,
};
