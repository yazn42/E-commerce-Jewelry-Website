/**
 * One-time backfill script — sets status = "Approved" for legacy AppReview documents where status is missing/unset.
 * Safe to re-run: documents with an existing status (Pending, Approved, Rejected) are never overwritten.
 *
 * Run from backend directory or project root:
 *   node backend/backfillAppReviews.js
 */
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, ".env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { backfillAppReviewStatuses } = require("./controllers/appReviewController");

(async () => {
  try {
    await connectDB();
    const result = await backfillAppReviewStatuses();
    console.log(
      `App reviews backfill completed successfully. Matched: ${result.matchedCount}, Modified: ${result.modifiedCount}.`
    );
  } catch (err) {
    console.error("Backfill failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
