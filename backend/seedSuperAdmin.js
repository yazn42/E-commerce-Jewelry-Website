/**
 * One-time seed script — creates the initial superadmin account.
 * Run once from the JW-Ecom directory:
 *   node seedSuperAdmin.js
 */
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, ".env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();
const mongoose = require("mongoose");
const User = require("./models/User");
const connectDB = require("./config/db");

const { validateSuperadminPassword } = require("./controllers/authController");

const SUPERADMIN = {
  name: "Super Admin",
  username: process.env.SUPERADMIN_USERNAME,
  password: process.env.SUPERADMIN_PASSWORD,
  role: "superadmin",
};
if (!SUPERADMIN.username || !SUPERADMIN.password) {
  console.error("Missing SUPERADMIN_USERNAME or SUPERADMIN_PASSWORD in .env");
  process.exit(1);
}
if (!validateSuperadminPassword(SUPERADMIN.password)) {
  console.error(
    "Superadmin password must be at least 6 characters long and contain at least one letter, one number, and one special symbol"
  );
  process.exit(1);
}

(async () => {
  await connectDB();

  const existing = await User.findOne({ username: SUPERADMIN.username });
if (existing) {
  existing.password = SUPERADMIN.password;
  await existing.save(); // pre("save") hook re-hashes it
  console.log(`Superadmin "${SUPERADMIN.username}" password updated.`);
  await mongoose.disconnect();
  return;
}

  await User.create(SUPERADMIN);
  console.log(`Superadmin "${SUPERADMIN.username}" created successfully.`);
  await mongoose.disconnect();
})();
