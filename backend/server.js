// Fix MongoDB Atlas SRV DNS resolution
const dns = require("dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const path = require("path");
const dotenv = require("dotenv");

// Load .env from backend directory or repository root before any app modules run
dotenv.config({ path: path.resolve(__dirname, ".env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

// Ensure both MONGO_URI and MONGODB_URI are synchronized
if (!process.env.MONGODB_URI && process.env.MONGO_URI) {
  process.env.MONGODB_URI = process.env.MONGO_URI;
}
if (!process.env.MONGO_URI && process.env.MONGODB_URI) {
  process.env.MONGO_URI = process.env.MONGODB_URI;
}

const connectDB = require("./config/db");
const app = require("./app");
const { startPeriodicRecovery, stopPeriodicRecovery } = require("./utils/cancellationHelper");

connectDB()
  .then(() => {
    // Non-blocking startup recovery plus 5-minute periodic interval
    startPeriodicRecovery();
  })
  .catch((err) => {
    console.error("Failed to connect to MongoDB:", err.message);
    process.exit(1);
  });

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Graceful shutdown handling
const handleShutdown = () => {
  stopPeriodicRecovery();
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", handleShutdown);
process.on("SIGTERM", handleShutdown);