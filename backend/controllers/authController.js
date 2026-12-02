const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const User = require("../models/User");
const { validateReferral, createReferral } = require("./referralController");

const generateToken = (user) => {
  return jwt.sign({ id: user._id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
};

// @route  POST /api/auth/register
// Public registration always creates a customer account.
// Admin/staff/superadmin accounts can only be created by a Super Admin
// through a separate protected endpoint — not covered by this route.
const registerUser = async (req, res, next) => {
  try {
    const { name, email, password, phone, address, referralCode } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required" });
    }

    const normalizedEmail = typeof email === "string" ? email.toLowerCase().trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ message: "Please provide a valid email address" });
    }
    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.status(400).json({ message: "User already exists" });
    }

    let referralValidation = null;
    if (referralCode && typeof referralCode === "string" && referralCode.trim()) {
      referralValidation = await validateReferral({
        referralCode,
        email: normalizedEmail,
        phone,
        address,
      });
      if (!referralValidation.valid) {
        return res.status(referralValidation.status || 400).json({ message: referralValidation.message });
      }
    }

    const maxAttempts = 3;
    let user;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const createPayload = {
          name,
          email: normalizedEmail,
          password,
          phone: phone || "",
          address: address || {},
          role: "customer",
        };
        if (attempt > 1) {
          createPayload.referralCode = User.makeReferralCode();
        }
        user = await User.create(createPayload);
        break;
      } catch (createErr) {
        if (User.isReferralCodeDuplicate(createErr) && attempt < maxAttempts) {
          continue;
        }
        throw createErr;
      }
    }

    if (referralValidation && referralValidation.referrer) {
      try {
        await createReferral({
          referrerId: referralValidation.referrer._id,
          referredId: user._id,
          referralCode: referralValidation.normalizedCode,
          email: normalizedEmail,
          phone,
          address,
        });
      } catch (refErr) {
        await User.findByIdAndDelete(user._id);
        throw refErr;
      }
    }

    res.status(201).json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      token: generateToken(user),
    });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/login
// Customers log in with { email, password }.
// Admin / staff / superadmin log in with { username, password }.
const loginUser = async (req, res, next) => {
  try {
    const { email, username, password } = req.body;

    if (!password || (!email && !username)) {
      return res.status(400).json({ message: "Provide email or username, and password" });
    }

    const query = email
      ? { email: email.toLowerCase().trim() }
      : { username: username.toLowerCase().trim() };

    const user = await User.findOne(query);

    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: "This account has been deactivated" });
    }

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      username: user.username,
      role: user.role,
      token: generateToken(user),
    });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/auth/me
const getMe = async (req, res, next) => {
  try {
    res.json(req.user);
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/auth/logout
const logoutUser = async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
    res.json({ message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
};

// Validation for Superadmin passwords:
// Minimum length 6, at least one alphabet (A-Z/a-z), at least one number (0-9), and at least one special symbol.
const validateSuperadminPassword = (password) => {
  if (typeof password !== "string" || password.length < 6) return false;
  if (!/[a-zA-Z]/.test(password)) return false;
  if (!/[0-9]/.test(password)) return false;
  if (!/[^a-zA-Z0-9\s]/.test(password)) return false;
  return true;
};

// ===========================================================================
// SELF-SERVICE CHANGE PASSWORD — PUT /api/auth/change-password
// Accessible by authenticated staff, admin, and superadmin.
// Verifies current password, then updates to newPassword using the existing
// Mongoose pre-save bcrypt hook (no manual hashing — avoids double-hashing).
// Increments tokenVersion to revoke all previously issued JWTs.
// Returns a fresh JWT so the caller's session continues uninterrupted.
// ===========================================================================
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "currentPassword and newPassword are required" });
    }

    if (typeof newPassword !== "string" || newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    // Role-specific validation: Superadmin passwords require letters, numbers, and special symbols
    const targetRole = req.user?.role?.toLowerCase();
    if (targetRole === "superadmin") {
      if (!validateSuperadminPassword(newPassword)) {
        return res.status(400).json({
          message:
            "Superadmin password must be at least 6 characters long and contain at least one letter, one number, and one special symbol",
        });
      }
    }

    // Load the user WITH the password field (protect middleware selects -password by default)
    const user = await User.findById(req.user._id).select("+password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.role === "superadmin" && !validateSuperadminPassword(newPassword)) {
      return res.status(400).json({
        message:
          "Superadmin password must be at least 6 characters long and contain at least one letter, one number, and one special symbol",
      });
    }

    const passwordMatches = await user.matchPassword(currentPassword);
    if (!passwordMatches) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: "New password cannot be the same as current password" });
    }

    // Assign plain text — the existing pre("save") hook bcrypt-hashes it
    user.password = newPassword;
    // Increment tokenVersion to invalidate all previously issued JWTs
    user.tokenVersion += 1;
    await user.save();

    res.json({
      message: "Password changed successfully",
      token: generateToken(user),
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// Helper: generate a SHA-256 hex digest of the given value.
// Used to hash OTPs and reset tokens before storing them in the database.
// ===========================================================================
const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

// ===========================================================================
// Helper: resolve a user from an identifier that may be a username or email.
// Returns the User document with reset fields selected, or null if not found.
// Fields marked select:false in the schema must be explicitly requested.
// ===========================================================================
const findUserByIdentifier = (identifier) => {
  const normalized = typeof identifier === "string" ? identifier.toLowerCase().trim() : "";
  return User.findOne({ $or: [{ username: normalized }, { email: normalized }] }).select(
    "+resetPasswordOtpHash +resetPasswordTokenHash +resetPasswordExpires +resetPasswordAttempts"
  );
};

// ===========================================================================
// FORGOT PASSWORD — POST /api/auth/forgot-password
// Accepts { identifier } (username or email).
// If a matching active account is found:
//   - generates a 6-digit cryptographically secure OTP
//   - stores a SHA-256 hash of the OTP (never plaintext)
//   - sets a 10-minute expiry
//   - resets failed-attempt counter to 0
//   - in non-production: logs the OTP to the server console ONLY
// Always returns the same generic message to prevent account enumeration.
//
// NOTE: No SMTP/email service is currently installed in this project.
//   Staff/admin/superadmin accounts without a registered email cannot receive
//   OTP by email. Those accounts must use PATCH /api/admin/users/:id/password
//   (Super Admin only) for account recovery.
// ===========================================================================
const forgotPassword = async (req, res, next) => {
  // Generic response — returned regardless of outcome to prevent account enumeration
  const GENERIC_RESPONSE = {
    message: "If an eligible account was found, recovery instructions have been dispatched.",
  };

  try {
    const { identifier } = req.body;

    if (!identifier || typeof identifier !== "string" || !identifier.trim()) {
      return res.json(GENERIC_RESPONSE);
    }

    const user = await findUserByIdentifier(identifier);

    // Always respond generically — do NOT reveal whether the account exists
    if (!user || !user.isActive) {
      return res.json(GENERIC_RESPONSE);
    }

    // Generate a 6-digit cryptographically secure OTP
    const otp = String(crypto.randomInt(100000, 999999));
    const otpHash = sha256(otp);
    const expires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    user.resetPasswordOtpHash = otpHash;
    user.resetPasswordExpires = expires;
    user.resetPasswordAttempts = 0;
    user.resetPasswordTokenHash = undefined; // clear any stale reset token
    await user.save({ validateBeforeSave: false });

    // === DELIVERY ===
    // No SMTP/email service is configured. In development/test environments,
    // the OTP is logged to the SERVER CONSOLE ONLY — never in the API response.
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.log(
        `[DEV-AUTH] OTP for recovery request — username: ${user.username || "n/a"}, email: ${user.email || "n/a"} | OTP: ${otp}`
      );
    }

    return res.json(GENERIC_RESPONSE);
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// VERIFY RESET OTP — POST /api/auth/verify-reset-otp
// Accepts { identifier, otp }.
// Validates the OTP hash and expiry. Enforces a 5-attempt limit.
// On success: generates a single-use reset token, stores its SHA-256 hash,
// sets a 10-minute expiry, clears the OTP, and returns the plain reset token
// (the caller needs it for the next step — POST /api/auth/reset-password).
// ===========================================================================
const verifyResetOtp = async (req, res, next) => {
  try {
    const { identifier, otp } = req.body;

    if (!identifier || !otp) {
      return res.status(400).json({ message: "identifier and otp are required" });
    }

    if (!/^\d{6}$/.test(String(otp).trim())) {
      return res.status(400).json({ message: "OTP must be a 6-digit number" });
    }

    const user = await findUserByIdentifier(identifier);

    if (!user || !user.isActive || !user.resetPasswordOtpHash || !user.resetPasswordExpires) {
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    // Check attempt limit BEFORE evaluating the OTP value
    if (user.resetPasswordAttempts >= 5) {
      user.resetPasswordOtpHash = undefined;
      user.resetPasswordExpires = undefined;
      user.resetPasswordAttempts = 0;
      await user.save({ validateBeforeSave: false });
      return res.status(429).json({ message: "Too many invalid attempts. Please request a new OTP." });
    }

    // Check expiry
    if (user.resetPasswordExpires < new Date()) {
      user.resetPasswordOtpHash = undefined;
      user.resetPasswordExpires = undefined;
      user.resetPasswordAttempts = 0;
      await user.save({ validateBeforeSave: false });
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    // Validate OTP by comparing hashes
    const submittedHash = sha256(String(otp).trim());
    if (submittedHash !== user.resetPasswordOtpHash) {
      user.resetPasswordAttempts += 1;
      await user.save({ validateBeforeSave: false });
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    // OTP is valid — generate a single-use reset token (64 hex chars)
    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenHash = sha256(resetToken);
    const resetExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    user.resetPasswordOtpHash = undefined;   // OTP consumed — cannot be reused
    user.resetPasswordAttempts = 0;
    user.resetPasswordTokenHash = resetTokenHash;
    user.resetPasswordExpires = resetExpires;
    await user.save({ validateBeforeSave: false });

    res.json({
      message: "OTP verified successfully",
      resetToken, // plain token returned to caller for use in reset-password step
    });
  } catch (err) {
    next(err);
  }
};

// ===========================================================================
// RESET PASSWORD — POST /api/auth/reset-password
// Accepts { identifier, resetToken, newPassword }.
// Validates the reset token (SHA-256 hash comparison) and expiry (single-use).
// Applies new password via the existing Mongoose pre-save bcrypt hook.
// Increments tokenVersion to revoke all previously issued JWTs.
// Clears all reset fields so the token cannot be reused.
// ===========================================================================
const resetPassword = async (req, res, next) => {
  try {
    const { identifier, resetToken, newPassword } = req.body;

    if (!identifier || !resetToken || !newPassword) {
      return res.status(400).json({ message: "identifier, resetToken, and newPassword are required" });
    }

    if (typeof newPassword !== "string" || newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    const user = await findUserByIdentifier(identifier);

    if (!user || !user.isActive || !user.resetPasswordTokenHash || !user.resetPasswordExpires) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    // Check expiry
    if (user.resetPasswordExpires < new Date()) {
      user.resetPasswordTokenHash = undefined;
      user.resetPasswordExpires = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    // Compare hashes — single-use enforcement
    const submittedHash = sha256(String(resetToken).trim());
    if (submittedHash !== user.resetPasswordTokenHash) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    // Apply the new password — pre-save hook will bcrypt-hash it (no double-hashing)
    user.password = newPassword;
    // Revoke all existing JWTs by advancing the tokenVersion
    user.tokenVersion += 1;
    // Clear all reset fields so the token cannot be reused
    user.resetPasswordOtpHash = undefined;
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordAttempts = 0;
    await user.save();

    res.json({ message: "Password has been reset successfully. Please log in with your new password." });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  registerUser,
  loginUser,
  getMe,
  logoutUser,
  changePassword,
  validateSuperadminPassword,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
};
