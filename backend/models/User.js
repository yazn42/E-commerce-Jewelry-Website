const crypto = require("crypto");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const REFERRAL_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const makeReferralCode = () => {
  const bytes = crypto.randomBytes(8);
  let code = "REF";
  for (let i = 0; i < 8; i++) {
    code += REFERRAL_CHARSET[bytes[i] % REFERRAL_CHARSET.length];
  }
  return code;
};

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please provide a valid email address"],
    },
    username: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6 },
    role: {
      type: String,
      enum: ["customer", "staff", "admin", "superadmin"],
      default: "customer",
    },
    isActive: { type: Boolean, default: true },
    // Incremented on logout to invalidate all previously issued JWTs.
    tokenVersion: { type: Number, default: 0 },
    referralCode: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      default: () => (typeof User !== "undefined" && User.makeReferralCode ? User.makeReferralCode() : makeReferralCode()),
    },
    rewardPoints: { type: Number, default: 0, min: 0 },
    creditedReferrals: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Referral" }],
      default: [],
      select: false,
    },
    restoredPointsOrders: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Order" }],
      default: [],
      select: false,
    },
    phone: { type: String, trim: true, default: "" },
    address: {
      street: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      pincode: { type: String, trim: true, default: "" },
    },
    // ── Password-reset fields (all optional; cleared after successful reset) ──
    resetPasswordOtpHash:   { type: String, select: false },
    resetPasswordTokenHash: { type: String, select: false },
    resetPasswordExpires:   { type: Date,   select: false },
    resetPasswordAttempts:  { type: Number, default: 0,  select: false },
  },
  { timestamps: true }
);

// customers need email, everyone else needs username
userSchema.pre("validate", function (next) {
  if (this.role === "customer" && !this.email) {
    return next(new Error("Email is required for customer accounts"));
  }
  if (this.role !== "customer" && !this.username) {
    return next(new Error("Username is required for staff/admin accounts"));
  }
  next();
});

userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.matchPassword = function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

const isReferralCodeDuplicate = (err) => {
  return Boolean(
    err &&
    (err.code === 11000 || err.code === 11001) &&
    (err.keyPattern?.referralCode ||
      err.keyValue?.referralCode ||
      (typeof err.message === "string" && err.message.includes("referralCode")))
  );
};

userSchema.statics.makeReferralCode = makeReferralCode;
userSchema.statics.isReferralCodeDuplicate = isReferralCodeDuplicate;

const User = mongoose.model("User", userSchema);
User.makeReferralCode = makeReferralCode;
User.isReferralCodeDuplicate = isReferralCodeDuplicate;

module.exports = User;
