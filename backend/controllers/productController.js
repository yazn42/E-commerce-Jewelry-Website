const mongoose = require("mongoose");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const cloudinary = require("../config/cloudinary");

// @route  GET /api/products
const getProducts = async (req, res, next) => {
  try {
    const { search, category, minPrice, maxPrice, material, available, status, sort, isRental, type, bestSeller } = req.query;
    if (bestSeller === "true" || sort === "best_sellers") {
      return getBestSellers(req, res, next);
    }
    const filter = {};

    // Section / Rental filter:
    // By default, only return purchase products so rental items never leak into regular Products
    if (isRental !== undefined) {
      if (isRental === "true" || isRental === true) {
        filter.isRental = true;
      } else if (isRental === "false" || isRental === false) {
        filter.isRental = { $ne: true };
      }
    } else if (type === "rental") {
      filter.isRental = true;
    } else if (type === "product") {
      filter.isRental = { $ne: true };
    } else if (type === "all") {
      // Don't filter by isRental
    } else {
      filter.isRental = { $ne: true };
    }

    // Section / Rental filter:
    // By default, only return purchase products so rental items never leak into regular Products
    if (isRental !== undefined) {
      if (isRental === "true" || isRental === true) {
        filter.isRental = true;
      } else if (isRental === "false" || isRental === false) {
        filter.isRental = { $ne: true };
      }
    } else if (type === "rental") {
      filter.isRental = true;
    } else if (type === "product") {
      filter.isRental = { $ne: true };
    } else if (type === "all") {
      // Don't filter by isRental
    } else {
      filter.isRental = { $ne: true };
    }

    // Auto-heal: Ensure products under rental categories have isRental: true
    Category.find({
      $or: [
        { type: "rental" },
        { name: { $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i } },
      ],
    })
      .select("_id")
      .lean()
      .then((rentalCats) => {
        const ids = (rentalCats || []).map((c) => c._id);
        if (ids.length > 0) {
          Product.updateMany(
            { category: { $in: ids }, isRental: { $ne: true } },
            { $set: { isRental: true } }
          ).exec().catch(() => {});
        }
      })
      .catch(() => {});

    // Auto-heal: Ensure products under product categories have isRental: false
    Category.find({
      type: "product",
      name: { $not: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i },
    })
      .select("_id")
      .lean()
      .then((prodCats) => {
        const ids = (prodCats || []).map((c) => c._id);
        if (ids.length > 0) {
          Product.updateMany(
            { category: { $in: ids }, isRental: { $ne: false } },
            { $set: { isRental: false } }
          ).exec().catch(() => {});
        }
      })
      .catch(() => {});

    // 1. Search filter: case-insensitive match on name or description
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { name: { $regex: regex } },
        { description: { $regex: regex } },
      ];
    }

    // 2. Category filter: validate ObjectId
    if (category) {
      if (!mongoose.Types.ObjectId.isValid(category)) {
        return res.status(400).json({ message: "Invalid category ID" });
      }
      filter.category = category;
      if (isRental === undefined && type === undefined) {
        const catDoc = await Category.findById(category).select("type");
        if (catDoc && catDoc.type === "rental") {
          filter.isRental = true;
        }
      }
    }

    // 3. Material filter (Gold, Silver, Diamond, Platinum, etc.)
    if (material && material.trim()) {
      const escapedMat = material.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.material = { $regex: new RegExp(escapedMat, "i") };
    }

    // 4. Status filter (Active, Inactive, Out of Stock)
    if (status && ["Active", "Inactive", "Out of Stock"].includes(status)) {
      filter.status = status;
    }

    // 5. Price range filter: numeric validation and minPrice <= maxPrice
    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined) {
        const min = Number(minPrice);
        if (minPrice === "" || isNaN(min) || min < 0) {
          return res.status(400).json({ message: "minPrice must be a valid non-negative number" });
        }
        filter.price.$gte = min;
      }

      if (maxPrice !== undefined) {
        const max = Number(maxPrice);
        if (maxPrice === "" || isNaN(max) || max < 0) {
          return res.status(400).json({ message: "maxPrice must be a valid non-negative number" });
        }
        filter.price.$lte = max;
      }

      if (minPrice !== undefined && maxPrice !== undefined) {
        if (Number(minPrice) > Number(maxPrice)) {
          return res.status(400).json({ message: "minPrice cannot be greater than maxPrice" });
        }
      }
    }

    // 6. Availability filter: must be true or false
    if (available !== undefined) {
      if (available === "true" || available === true) {
        filter.available = true;
      } else if (available === "false" || available === false) {
        filter.available = false;
      } else {
        return res.status(400).json({ message: "available must be true or false" });
      }
    }

    // 7. Sorting: price_asc, price_desc, newest, popular, rating, or default (newest)
    let sortOptions = { createdAt: -1 };
    if (sort) {
      if (sort === "price_asc") {
        sortOptions = { price: 1 };
      } else if (sort === "price_desc") {
        sortOptions = { price: -1 };
      } else if (sort === "newest") {
        sortOptions = { createdAt: -1 };
      } else if (sort === "popular") {
        sortOptions = { reviewCount: -1, averageRating: -1, createdAt: -1 };
      } else if (sort === "rating") {
        sortOptions = { averageRating: -1, reviewCount: -1, createdAt: -1 };
      } else {
        return res.status(400).json({
          message: "Invalid sort option. Allowed values: price_asc, price_desc, newest, popular, rating",
        });
      }
    }

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;

    if (hasPagination) {
      const page = Math.max(1, parseInt(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
      const skip = (page - 1) * limit;

      const [products, total] = await Promise.all([
        Product.find(filter)
          .populate("category", "name type")
          .sort(sortOptions)
          .skip(skip)
          .limit(limit)
          .lean(),
        Product.countDocuments(filter),
      ]);

      return res.json({ products, total, page, pages: Math.ceil(total / limit) });
    }

    const products = await Product.find(filter)
      .populate("category", "name type")
      .sort(sortOptions)
      .lean();

    res.json(products);

  } catch (err) {
    next(err);
  }
};

// @route  GET /api/products/:id
const getProductById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }
    const product = await Product.findById(req.params.id).populate("category", "name");
    if (!product) return res.status(404).json({ message: "Product not found" });

    // Fetch related products in the same category
    const relatedProducts = await Product.find({
      category: product.category,
      _id: { $ne: product._id },
      available: true,
      status: "Active",
    }).limit(4);

    const productObj = product.toObject ? product.toObject() : { ...product };
    res.json({
      ...productObj,
      relatedProducts,
    });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/products
const createProduct = async (req, res, next) => {
  try {
    const {
      name,
      description,
      price,
      stock,
      category,
      available,
      material,
      weight,
      size,
      status,
      isRental,
    } = req.body;

    if (!name || price === undefined || !category) {
      return res.status(400).json({ message: "Name, price, and category are required" });
    }

    if (!mongoose.Types.ObjectId.isValid(category)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }
    const categoryDoc = await Category.findById(category);
    if (!categoryDoc) return res.status(400).json({ message: "Category does not exist" });

    // Validate category vs rental section
    const isRentalCategory =
      categoryDoc.type === "rental" ||
      /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i.test(categoryDoc.name);

    const itemIsRental =
      isRental === true || isRental === "true" || isRentalCategory;

    if (isRental === false && isRentalCategory) {
      return res.status(400).json({ message: "Cannot assign a rental category to a purchase product" });
    }
    if ((isRental === true || isRental === "true") && !isRentalCategory && categoryDoc.type === "product") {
      return res.status(400).json({ message: "Cannot assign a purchase category to a rental item" });
    }

    const priceValue = Number(price);

if (price === "" || isNaN(priceValue) || priceValue < 0) {
  return res.status(400).json({
    message: "Price must be a non-negative number"
  });
}
    const stockValue = stock !== undefined ? Number(stock) : 0;

if (isNaN(stockValue) || stockValue < 0) {
  return res.status(400).json({
    message: "Stock must be a non-negative number"
  });
}

    // Validate weight: if the trimmed value starts with a numeric token, it must be non-negative
    if (weight !== undefined && weight !== null && weight !== "") {
      const weightStr = typeof weight === "string" ? weight.trim() : String(weight).trim();
      const weightNum = parseFloat(weightStr);
      if (!isNaN(weightNum) && weightNum < 0) {
        return res.status(400).json({ message: "Weight must be a non-negative value" });
      }
    }

    // Validate size: if the trimmed value starts with a numeric token, it must be non-negative
    if (size !== undefined && size !== null && size !== "") {
      const sizeStr = typeof size === "string" ? size.trim() : String(size).trim();
      const sizeNum = parseFloat(sizeStr);
      if (!isNaN(sizeNum) && sizeNum < 0) {
        return res.status(400).json({ message: "Size must be a non-negative value" });
      }
    }

    const stockVal = stock !== undefined ? stock : 0;
    if (status && !["Active", "Inactive", "Out of Stock"].includes(status)) {
      return res.status(400).json({ message: "Invalid product status" });
    }
    const initialStatus = stockVal === 0 ? "Out of Stock" : (status || "Active");
    const uploadedFiles = (req.files || []).map((file) => ({
  url: file.path,
  publicId: file.filename,
}));

    const product = await Product.create({
      name,
      description: description || "",
      price: priceValue,
      stock: stockVal,
      category,
      material: material || "",
      weight: weight || "",
      size: size || "",
      status: initialStatus,
      available: initialStatus === "Active" && stockVal > 0 && (available !== undefined ? available : true),
      images: uploadedFiles,
      isRental: itemIsRental,
      createdBy: req.user ? req.user._id : undefined,
    });

    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
};

// @route  PUT /api/products/:id
const updateProduct = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const existingProduct = await Product.findById(req.params.id);
    if (!existingProduct) return res.status(404).json({ message: "Product not found" });

    // Explicit field whitelist to prevent mass-assignment
    const {
      name,
      description,
      price,
      stock,
      category,
      available,
      material,
      weight,
      size,
      status,
    } = req.body;

    const updateData = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ message: "Name cannot be empty" });
      }
      updateData.name = name.trim();
    }

    if (description !== undefined) {
      updateData.description = typeof description === "string" ? description.trim() : "";
    }

    if (material !== undefined) {
      updateData.material = typeof material === "string" ? material.trim() : "";
    }

    if (weight !== undefined) {
      const weightStr = typeof weight === "string" ? weight.trim() : String(weight ?? "").trim();
      if (weightStr !== "") {
        const weightNum = parseFloat(weightStr);
        if (!isNaN(weightNum) && weightNum < 0) {
          return res.status(400).json({ message: "Weight must be a non-negative value" });
        }
      }
      updateData.weight = weightStr;
    }

    if (size !== undefined) {
      const sizeStr = typeof size === "string" ? size.trim() : String(size ?? "").trim();
      if (sizeStr !== "") {
        const sizeNum = parseFloat(sizeStr);
        if (!isNaN(sizeNum) && sizeNum < 0) {
          return res.status(400).json({ message: "Size must be a non-negative value" });
        }
      }
      updateData.size = sizeStr;
    }

    if (category !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(category)) {
        return res.status(400).json({ message: "Invalid category ID" });
      }
      const categoryDoc = await Category.findById(category);
      if (!categoryDoc) {
        return res.status(400).json({ message: "Category does not exist" });
      }
      const isRentalCategory =
        categoryDoc.type === "rental" ||
        /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i.test(categoryDoc.name);

      const isRentalTarget = req.body.isRental !== undefined
        ? (req.body.isRental === true || req.body.isRental === "true")
        : Boolean(existingProduct.isRental);

      if (isRentalTarget && !isRentalCategory && categoryDoc.type === "product") {
        return res.status(400).json({ message: "Cannot assign a purchase category to a rental item" });
      }
      if (!isRentalTarget && isRentalCategory) {
        return res.status(400).json({ message: "Cannot assign a rental category to a purchase product" });
      }

      updateData.category = category;
      updateData.isRental = isRentalCategory;
    }

    if (req.body.isRental !== undefined && category === undefined) {
      updateData.isRental = req.body.isRental === true || req.body.isRental === "true";
    }

    if (price !== undefined) {
      const numericPrice = Number(price);
      if (!Number.isFinite(numericPrice) || numericPrice < 0) {
        return res.status(400).json({ message: "Price must be a non-negative number" });
      }
      updateData.price = numericPrice;
    }

    if (stock !== undefined) {
      const numericStock = Number(stock);
      if (!Number.isFinite(numericStock) || numericStock < 0) {
        return res.status(400).json({ message: "Stock must be a non-negative number" });
      }
      updateData.stock = numericStock;
    }

    if (status !== undefined) {
      if (!["Active", "Inactive", "Out of Stock"].includes(status)) {
        return res.status(400).json({ message: "Invalid product status" });
      }
    }

    const newStock = updateData.stock !== undefined ? updateData.stock : existingProduct.stock;
    const newStatus = newStock === 0 ? "Out of Stock" : (status || existingProduct.status);
    updateData.status = newStatus;
    updateData.available = newStatus === "Active" && newStock > 0 &&
      (available !== undefined ? Boolean(available) : existingProduct.available);

    const uploadedFiles = (req.files || []).map((file) => ({
  url: file.path,
  publicId: file.filename,
}));

if (uploadedFiles.length) {
  const oldImages = existingProduct.images || [];

  await Promise.all(
    oldImages
      .filter((image) => image?.publicId)
      .map((image) => cloudinary.uploader.destroy(image.publicId))
  );

  updateData.images = uploadedFiles;
}

    const product = await Product.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true,
    });

    res.json(product);
  } catch (err) {
    next(err);
  }
};

// @route  DELETE /api/products/:id
const deleteProduct = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid product ID" });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    await Promise.all(
  (product.images || [])
    .filter((image) => image?.publicId)
    .map((image) => cloudinary.uploader.destroy(image.publicId))
);

    await product.deleteOne();
    res.json({ message: "Product deleted" });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/products/best-sellers
// @desc   Get products ranked by actual verified units sold
const getBestSellers = async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));

    // Aggregate completed sales from OrderItem & Order:
    // Eligible criteria:
    // 1. Order status is not 'Cancelled'
    // 2. Payment status is 'Paid'
    // 3. Item was not restored (isRestored !== true)
    const pipeline = [
      {
        $match: {
          isRestored: { $ne: true },
        },
      },
      {
        $lookup: {
          from: "orders",
          localField: "orderId",
          foreignField: "_id",
          as: "order",
        },
      },
      {
        $unwind: "$order",
      },
      {
        $match: {
          "order.orderStatus": { $ne: "Cancelled" },
          "order.paymentStatus": "Paid",
        },
      },
      {
        $group: {
          _id: {
            productId: "$productId",
            orderId: "$order._id",
          },
          orderUnits: { $sum: "$quantity" },
        },
      },
      {
        $group: {
          _id: "$_id.productId",
          totalSold: { $sum: "$orderUnits" },
          salesCount: { $sum: 1 },
        },
      },
      {
        $match: {
          totalSold: { $gt: 0 },
        },
      },
      {
        $sort: {
          totalSold: -1,
          salesCount: -1,
          _id: 1,
        },
      },
      {
        $lookup: {
          from: "products",
          localField: "_id",
          foreignField: "_id",
          as: "product",
        },
      },
      {
        $unwind: "$product",
      },
      {
        $match: {
          "product.status": { $ne: "Inactive" },
          "product.available": { $ne: false },
          "product.isRental": { $ne: true },
        },
      },
      {
        $limit: limit,
      },
      {
        $lookup: {
          from: "categories",
          localField: "product.category",
          foreignField: "_id",
          as: "categoryDoc",
        },
      },
      {
        $project: {
          _id: "$product._id",
          name: "$product.name",
          description: "$product.description",
          price: "$product.price",
          images: "$product.images",
          image: "$product.image",
          category: {
            $cond: [
              { $gt: [{ $size: "$categoryDoc" }, 0] },
              {
                _id: { $arrayElemAt: ["$categoryDoc._id", 0] },
                name: { $arrayElemAt: ["$categoryDoc.name", 0] },
                type: { $arrayElemAt: ["$categoryDoc.type", 0] },
              },
              "$product.category",
            ],
          },
          material: "$product.material",
          weight: "$product.weight",
          size: "$product.size",
          stock: "$product.stock",
          status: "$product.status",
          available: "$product.available",
          isRental: "$product.isRental",
          isFeatured: "$product.isFeatured",
          featured: "$product.featured",
          averageRating: "$product.averageRating",
          reviewCount: "$product.reviewCount",
          createdAt: "$product.createdAt",
          updatedAt: "$product.updatedAt",
          totalSold: "$totalSold",
          salesCount: "$salesCount",
        },
      },
    ];

    const bestSellers = await OrderItem.aggregate(pipeline);
    res.json(bestSellers);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  getBestSellers,
};

