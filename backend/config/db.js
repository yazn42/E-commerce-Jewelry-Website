const mongoose = require("mongoose");

const connectDB = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;

  if (!uri) {
    console.error("MONGODB_URI is not defined. Check your .env file.");
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(uri);
    console.log(`MongoDB connected: ${conn.connection.host}`);

    // Clean up obsolete name_1 single-field unique index if present on categories collection
    try {
      const categoryCollection = mongoose.connection.collection("categories");
      const indexes = await categoryCollection.indexes();
      if (indexes.some((idx) => idx.name === "name_1")) {
        await categoryCollection.dropIndex("name_1");
        console.log("Dropped legacy unique index name_1 on categories");
      }

      // Ensure Party Wear and Bridal categories are set to rental category
      await categoryCollection.updateMany(
        {
          name: { $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i },
          $or: [{ type: { $ne: "rental" } }, { type: { $exists: false } }],
        },
        { $set: { type: "rental" } }
      );

      // Ensure legacy product categories without type default to 'product'
      await categoryCollection.updateMany(
        {
          name: { $not: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i },
          $or: [{ type: { $exists: false } }, { type: null }],
        },
        { $set: { type: "product" } }
      );

      // Ensure all products in rental categories have isRental: true
      const rentalCategories = await categoryCollection
        .find({
          $or: [
            { type: "rental" },
            { name: { $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i } },
          ],
        })
        .toArray();
      const rentalCatIds = rentalCategories.map((c) => c._id);
      if (rentalCatIds.length > 0) {
        const productCollection = mongoose.connection.collection("products");
        await productCollection.updateMany(
          {
            category: { $in: rentalCatIds },
            isRental: { $ne: true },
          },
          { $set: { isRental: true } }
        );
      }

      // Ensure all products in product categories have isRental: false
      const productCategories = await categoryCollection
        .find({
          type: "product",
          name: { $not: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i },
        })
        .toArray();
      const productCatIds = productCategories.map((c) => c._id);
      if (productCatIds.length > 0) {
        const productCollection = mongoose.connection.collection("products");
        await productCollection.updateMany(
          {
            category: { $in: productCatIds },
            isRental: { $ne: false },
          },
          { $set: { isRental: false } }
        );
      }
    } catch (cleanupErr) {
      console.warn("Category index/type sync notice:", cleanupErr.message);
    }
  } catch (err) {
    console.error(`MongoDB connection error: ${err.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
