const crypto = require("crypto");
const mongoose = require("mongoose");
const Referral = require("../models/Referral");
const ReferralAttempt = require("../models/ReferralAttempt");
const ReferralSettings = require("../models/ReferralSettings");
const User = require("../models/User");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const { createNotification } = require("../utils/notificationHelper");

const addressHash = (address = {}) => {
  const value = [address.street, address.city, address.state, address.pincode]
    .map((part) => String(part || "").trim().toLowerCase()).join("|");
  return value.replaceAll("|", "") ? crypto.createHash("sha256").update(value).digest("hex") : "";
};

const getSettings = () => ReferralSettings.findOneAndUpdate(
  { key: "default" }, { $setOnInsert: { key: "default" } }, { new: true, upsert: true, setDefaultsOnInsert: true }
);

// Validates referral code before customer registration
const validateReferral = async ({ referralCode, email, phone, address }) => {
  if (!referralCode || !String(referralCode).trim()) {
    return { valid: true, referrer: null };
  }
  const normalizedCode = String(referralCode).trim().toUpperCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = String(phone || "").trim();
  const attemptedAddressHash = addressHash(address);
  const settings = await getSettings();

  const log = async (outcome, reason, referrerId = null) => ReferralAttempt.create({
    referralCode: normalizedCode, referrerId, attemptedEmail: normalizedEmail, attemptedPhone: normalizedPhone,
    attemptedAddressHash, outcome, reason,
  });

  if (!settings.enabled) {
    await log("Invalid", "Referral program is disabled");
    return { valid: false, status: 400, message: "Referral program is currently disabled" };
  }

  const referrer = await User.findOne({ referralCode: normalizedCode });
  if (!referrer || referrer.role !== "customer" || referrer.isActive === false) {
    await log("Invalid", "Referral code does not exist");
    return { valid: false, status: 400, message: "Invalid referral code" };
  }

  const referrerAddressHash = addressHash(referrer.address);
  let reason = "";
  if (referrer.email && referrer.email.toLowerCase() === normalizedEmail) {
    reason = "Self-referral: matching email";
  } else if (normalizedPhone && referrer.phone && normalizedPhone === String(referrer.phone).trim()) {
    reason = "Self-referral: matching phone";
  } else if (attemptedAddressHash && referrerAddressHash && attemptedAddressHash === referrerAddressHash) {
    reason = "Self-referral: matching address";
  }

  if (reason) {
    await log("Blocked", reason, referrer._id);
    return { valid: false, status: 400, message: "Self-referrals are not allowed" };
  }

  return {
    valid: true,
    referrer,
    normalizedCode,
    normalizedEmail,
    normalizedPhone,
    attemptedAddressHash,
  };
};

// Creates a Referral document and logs an Accepted ReferralAttempt after referee is persisted
const createReferral = async ({ referrerId, referredId, referralCode, email, phone, address }) => {
  const normalizedCode = String(referralCode).trim().toUpperCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = String(phone || "").trim();
  const attemptedAddressHash = addressHash(address);

  const referral = await Referral.create({
    referrerId,
    referredId,
    referralCode: normalizedCode,
  });

  await ReferralAttempt.create({
    referralCode: normalizedCode,
    referrerId,
    attemptedEmail: normalizedEmail,
    attemptedPhone: normalizedPhone,
    attemptedAddressHash,
    outcome: "Accepted",
    reason: "",
    referredId,
  });

  return referral;
};

// Called only during registration, before or after the new customer is persisted.
const registerReferral = async ({ referralCode, email, phone, address, referredId }) => {
  if (!referralCode || !String(referralCode).trim()) return null;
  const validation = await validateReferral({ referralCode, email, phone, address });
  if (!validation.valid) return null;
  if (!referredId) return validation.referrer._id;

  if (await Referral.exists({ referredId })) {
    await ReferralAttempt.create({
      referralCode: validation.normalizedCode,
      referrerId: validation.referrer._id,
      attemptedEmail: validation.normalizedEmail,
      attemptedPhone: validation.normalizedPhone,
      attemptedAddressHash: validation.attemptedAddressHash,
      outcome: "Blocked",
      reason: "Customer has already been referred",
      referredId,
    });
    return null;
  }

  await createReferral({
    referrerId: validation.referrer._id,
    referredId,
    referralCode: validation.normalizedCode,
    email,
    phone,
    address,
  });
  return validation.referrer._id;
};

const getMyReferral = async (req, res, next) => {
  try {
    const referral = await Referral.find({ referrerId: req.user._id })
      .populate("referredId", "name email createdAt")
      .sort({ createdAt: -1 });
    const settings = await getSettings();
    res.json({
      referralCode: req.user.referralCode,
      referralLink: `${process.env.FRONTEND_URL || "http://localhost:3000"}/register?ref=${req.user.referralCode}`,
      rewardPoints: req.user.rewardPoints,
      settings: {
        refereeDiscountType: settings.refereeDiscountType,
        refereeDiscountValue: settings.refereeDiscountValue,
        referrerRewardPoints: settings.referrerRewardPoints,
        pointConversionRate: settings.pointConversionRate ?? 1,
        maxRedemptionPointsPerOrder: settings.maxRedemptionPointsPerOrder ?? 0,
        minRedemptionPoints: settings.minRedemptionPoints ?? 0,
      },
      referrals: referral,
    });
  } catch (err) { next(err); }
};

const getAdminReferrals = async (req, res, next) => {
  try {
    const { status } = req.query;
    const filter = status ? { status } : {};
    const referrals = await Referral.find(filter).populate("referrerId", "name email referralCode").populate("referredId", "name email phone address").populate("firstOrderId", "_id totalAmount originalAmount couponCode couponDiscount referralDiscount orderStatus createdAt deliveredAt").sort({ createdAt: -1 });
    const attempts = await ReferralAttempt.find({ outcome: { $ne: "Accepted" } }).populate("referrerId", "name email").sort({ createdAt: -1 }).limit(100);
    res.json({ referrals, blockedOrInvalidAttempts: attempts });
  } catch (err) { next(err); }
};

const getAdminReferralById = async (req, res, next) => {
  try {
    if (!require("mongoose").Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid referral ID" });
    const referral = await Referral.findById(req.params.id).populate("referrerId", "name email phone referralCode").populate("referredId", "name email phone address").populate("firstOrderId");
    if (!referral) return res.status(404).json({ message: "Referral not found" });
    const items = referral.firstOrderId ? await OrderItem.find({ orderId: referral.firstOrderId._id }) : [];
    res.json({ referral, order: referral.firstOrderId, orderItems: items });
  } catch (err) { next(err); }
};

const getReferralSettings = async (req, res, next) => {
  try { res.json(await getSettings()); } catch (err) { next(err); }
};

const updateReferralSettings = async (req, res, next) => {
  try {
    const allowed = [
      "enabled",
      "refereeDiscountType",
      "refereeDiscountValue",
      "referrerRewardPoints",
      "minimumOrderAmount",
      "pointConversionRate",
      "maxRedemptionPointsPerOrder",
      "minRedemptionPoints",
    ];
    const update = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
    if (update.refereeDiscountType && !["percentage", "fixed"].includes(update.refereeDiscountType)) {
      return res.status(400).json({ message: "Invalid referee discount type" });
    }
    // 1. Integer point settings
    const integerFields = ["referrerRewardPoints", "maxRedemptionPointsPerOrder", "minRedemptionPoints"];
    for (const key of integerFields) {
      if (update[key] !== undefined) {
        if (typeof update[key] !== "number" || !Number.isInteger(update[key]) || update[key] < 0) {
          return res.status(400).json({ message: `${key} must be a non-negative integer` });
        }
      }
    }
    // 2. Non-negative finite currency amounts
    const currencyFields = ["refereeDiscountValue", "minimumOrderAmount"];
    for (const key of currencyFields) {
      if (update[key] !== undefined) {
        if (typeof update[key] !== "number" || !Number.isFinite(update[key]) || update[key] < 0) {
          return res.status(400).json({ message: `${key} must be a non-negative number` });
        }
      }
    }
    // 3. Positive finite conversion rate
    if (update.pointConversionRate !== undefined) {
      if (typeof update.pointConversionRate !== "number" || !Number.isFinite(update.pointConversionRate) || update.pointConversionRate <= 0) {
        return res.status(400).json({ message: "pointConversionRate must be a positive number greater than zero" });
      }
    }
    if (update.enabled !== undefined && typeof update.enabled !== "boolean") {
      return res.status(400).json({ message: "enabled must be a boolean" });
    }
    const settings = await ReferralSettings.findOneAndUpdate(
      { key: "default" },
      { $set: update, $setOnInsert: { key: "default" } },
      { new: true, upsert: true, runValidators: true }
    );
    res.json(settings);
  } catch (err) { next(err); }
};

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

// Retry commit according to MongoDB specification:
// Errors labeled UnknownTransactionCommitResult indicate the commit was initiated
// but unconfirmed; retrying commitTransaction() on the same session is idempotent.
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

// ===========================================================================
// SHARED REFERRAL REWARD PROCESSOR
// Atomically transitions a Pending referral to Completed and awards reward points
// to the referrer. Prevents duplicate and concurrent crediting via atomic queries.
// Reusable by both manual admin completion and automatic order confirmation.
// ===========================================================================
const awardReferralReward = async ({ referralId, note, expectedOrderId }) => {
  if (!mongoose.Types.ObjectId.isValid(referralId)) {
    return { error: "invalid_id", status: 400, message: "Invalid referral ID" };
  }

  const referral = await Referral.findById(referralId);
  if (!referral) {
    return { error: "not_found", status: 404, message: "Referral not found" };
  }

  // Check eligibility: Cancelled referrals cannot be completed/rewarded
  if (referral.status === "Cancelled") {
    return { error: "ineligible", status: 400, message: "Cannot complete a cancelled referral" };
  }

  // When expectedOrderId is supplied (automatic order confirmation):
  // Verify that the referral has an associated first order and that it matches expectedOrderId
  if (expectedOrderId) {
    if (!referral.firstOrderId) {
      return { error: "ineligible", status: 400, message: "Referral does not have an associated first order" };
    }
    if (!referral.firstOrderId.equals(expectedOrderId)) {
      return { error: "ineligible", status: 400, message: "Order is not the designated first order for this referral" };
    }
  }

  // Check referrer existence
  const referrer = await User.findById(referral.referrerId);
  if (!referrer) {
    return { error: "ineligible", status: 400, message: "Referrer user account not found" };
  }

  const alreadyCredited = Boolean(await User.exists({
    _id: referral.referrerId,
    creditedReferrals: referral._id,
  }));

  // Already completed & rewarded -> idempotent return, do not credit again
  if (referral.status === "Completed" || referral.rewardGivenAt) {
    if (typeof note === "string") {
      referral.note = note.trim();
      await referral.save();
    }

    // Historical completed referral without rewardGivenAt (e.g. Test 24)
    // or already credited referral -> do not credit again
    if (!referral.rewardGivenAt || alreadyCredited) {
      return { success: true, alreadyCompleted: true, referral, pointsAwarded: 0 };
    }

    // Recovery path (Scenario 1 & 2 crash recovery):
    // Referral was marked Completed, but referrer was never credited in creditedReferrals
    const settings = await getSettings();
    const points =
      typeof settings?.referrerRewardPoints === "number" && settings.referrerRewardPoints >= 0
        ? settings.referrerRewardPoints
        : 100;

    const recoveredUser = await User.findOneAndUpdate(
      {
        _id: referral.referrerId,
        creditedReferrals: { $ne: referral._id },
      },
      {
        ...(points > 0 ? { $inc: { rewardPoints: points } } : {}),
        $addToSet: { creditedReferrals: referral._id },
      },
      { new: true }
    );

    if (!recoveredUser) {
      const referrerExists = await User.exists({ _id: referral.referrerId });
      if (!referrerExists) {
        return { error: "ineligible", status: 400, message: "Referrer user account not found" };
      }
      return {
        success: true,
        alreadyCompleted: true,
        referral,
        pointsAwarded: 0,
      };
    }

    return {
      success: true,
      alreadyCompleted: false,
      recovered: true,
      referral,
      pointsAwarded: points,
    };
  }

  const settings = await getSettings();
  const points =
    typeof settings?.referrerRewardPoints === "number" && settings.referrerRewardPoints >= 0
      ? settings.referrerRewardPoints
      : 100;

  const topologyType = mongoose.connection.client?.topology?.description?.type;
  const supportsTransactions =
    topologyType === "ReplicaSetWithPrimary" || topologyType === "Sharded";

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

  let referralUpdated = false;
  let userPointsCredited = false;
  let updatedReferral = null;
  let commitAttempted = false;

  try {
    const matchFilter = { _id: referral._id, status: "Pending", rewardGivenAt: null };
    if (expectedOrderId) {
      matchFilter.firstOrderId = expectedOrderId;
    }

    // Atomic transition: only succeeds if still Pending and not yet rewarded
    updatedReferral = await Referral.findOneAndUpdate(
      matchFilter,
      {
        $set: {
          status: "Completed",
          referrerRewardPoints: points,
          rewardGivenAt: new Date(),
          ...(typeof note === "string" ? { note: note.trim() } : {}),
        },
      },
      { new: true, ...sessionOpt }
    );

    // If another concurrent request already completed it
    if (!updatedReferral) {
      if (useTransaction && session) {
        try { await session.abortTransaction(); } catch {}
        try { await session.endSession(); } catch {}
      }
      const freshReferral = await Referral.findById(referral._id);
      if (!freshReferral) {
        return { error: "not_found", status: 404, message: "Referral not found" };
      }
      return { success: true, alreadyCompleted: true, referral: freshReferral, pointsAwarded: 0 };
    }

    referralUpdated = true;

    // Credit referrer points balance atomically with unique referral deduplication
    if (points > 0) {
      const userUpdate = await User.findByIdAndUpdate(
        updatedReferral.referrerId,
        {
          $inc: { rewardPoints: points },
          $addToSet: { creditedReferrals: updatedReferral._id },
        },
        { new: true, ...sessionOpt }
      );

      if (!userUpdate) {
        if (useTransaction && session) {
          try { await session.abortTransaction(); } catch {}
          try { await session.endSession(); } catch {}
        } else {
          // Compensate in standalone mode: rollback referral
          await Referral.findOneAndUpdate(
            {
              _id: updatedReferral._id,
              status: "Completed",
              rewardGivenAt: updatedReferral.rewardGivenAt,
            },
            {
              $set: {
                status: "Pending",
                referrerRewardPoints: 0,
                rewardGivenAt: null,
                note: referral.note || "",
              },
            }
          );
        }
        return { error: "user_not_found", status: 400, message: "Referrer user account not found" };
      }

      userPointsCredited = true;
    }

    if (useTransaction && session) {
      commitAttempted = true;
      await commitWithRetry(session);
      try { await session.endSession(); } catch {}
    }

    // Send notification to referrer (best-effort, outside transaction)
    if (updatedReferral.referrerId) {
      try {
        await createNotification({
          recipient: updatedReferral.referrerId,
          title: "Referral reward received",
          message: `You received ${points} reward points for your referral.`,
        });
      } catch {
        // Best-effort notification, do not fail the award
      }
    }

    return { success: true, alreadyCompleted: false, referral: updatedReferral, pointsAwarded: points };
  } catch (err) {
    if (useTransaction && session) {
      if (!commitAttempted) {
        try { await session.abortTransaction(); } catch {}
      }
      try { await session.endSession(); } catch {}
    } else {
      // Standalone compensation:
      // 1. Compensate User points ONLY if THIS specific referral was credited in creditedReferrals!
      // This guarantees that concurrent rewards for the same user are NEVER reversed!
      if (updatedReferral?.referrerId && points > 0) {
        try {
          await User.findOneAndUpdate(
            {
              _id: updatedReferral.referrerId,
              creditedReferrals: updatedReferral._id,
            },
            {
              $inc: { rewardPoints: -points },
              $pull: { creditedReferrals: updatedReferral._id },
            }
          );
        } catch {}
      }

      // 2. If referral was updated to Completed, compensate by rolling back to Pending!
      if (referralUpdated && updatedReferral?._id) {
        try {
          await Referral.findOneAndUpdate(
            {
              _id: updatedReferral._id,
              status: "Completed",
              rewardGivenAt: updatedReferral.rewardGivenAt,
            },
            {
              $set: {
                status: "Pending",
                referrerRewardPoints: 0,
                rewardGivenAt: null,
                note: referral.note || "",
              },
            }
          );
        } catch {}
      }
    }
    throw err;
  }
};

// ===========================================================================
// ADMIN REFERRAL STATUS & NOTE UPDATE — PATCH /api/admin/referrals/:id/status
// Allows admin / superadmin to change referral status (Pending / Completed)
// and attach an administrative note. Safe one-time reward processing on completion.
// ===========================================================================
const updateReferralStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid referral ID" });
    }

    if (!status || !["Pending", "Completed"].includes(status)) {
      return res.status(400).json({ message: "Invalid status. Supported statuses are: Pending, Completed" });
    }

    if (note !== undefined) {
      if (typeof note !== "string") {
        return res.status(400).json({ message: "Note must be a string" });
      }
      if (note.length > 1000) {
        return res.status(400).json({ message: "Note cannot exceed 1000 characters" });
      }
    }

    const referral = await Referral.findById(id);
    if (!referral) {
      return res.status(404).json({ message: "Referral not found" });
    }

    if (status === "Completed") {
      const result = await awardReferralReward({ referralId: id, note });
      if (result.error) {
        return res.status(result.status || 400).json({ message: result.message });
      }

      const populated = await Referral.findById(result.referral._id)
        .populate("referrerId", "name email phone referralCode")
        .populate("referredId", "name email phone address")
        .populate("firstOrderId", "_id totalAmount originalAmount couponCode couponDiscount referralDiscount orderStatus createdAt deliveredAt");

      return res.json({
        message: result.alreadyCompleted
          ? "Referral already completed"
          : "Referral completed and reward points awarded successfully",
        referral: populated,
      });
    }

    if (status === "Pending") {
      // Safer policy: Do not allow a rewarded/completed referral to revert to Pending
      if (referral.status === "Completed" || referral.rewardGivenAt) {
        return res.status(400).json({
          message: "Cannot revert a rewarded or completed referral to Pending",
        });
      }

      if (referral.status === "Cancelled") {
        return res.status(400).json({
          message: "Cannot revert a cancelled referral to Pending",
        });
      }

      if (typeof note === "string") {
        referral.note = note.trim();
        await referral.save();
      }

      const populated = await Referral.findById(referral._id)
        .populate("referrerId", "name email phone referralCode")
        .populate("referredId", "name email phone address")
        .populate("firstOrderId", "_id totalAmount originalAmount couponCode couponDiscount referralDiscount orderStatus createdAt deliveredAt");

      return res.json({
        message: "Referral status updated successfully",
        referral: populated,
      });
    }
  } catch (err) {
    next(err);
  }
};

module.exports = {
  addressHash,
  getSettings,
  validateReferral,
  createReferral,
  registerReferral,
  getMyReferral,
  getAdminReferrals,
  getAdminReferralById,
  getReferralSettings,
  updateReferralSettings,
  awardReferralReward,
  updateReferralStatus,
  commitWithRetry,
  isUnknownCommitError,
};
