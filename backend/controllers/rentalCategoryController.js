const mongoose = require("mongoose");
const Category = require("../models/Category");
const Product = require("../models/Product");
const Rental = require("../models/Rental");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// =========================================================
// RENTAL CATEGORY MANAGEMENT
// =========================================================

// @route GET /api/rentals/categories
// @desc List all rental categories
const getRentalCategories = async (req, res, next) => {
  try {
    const { status } = req.query;

    const filter = {
      $or: [
        { type: "rental" },
        {
          name: {
            $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i,
          },
        },
      ],
    };

    if (status && ["Active", "Inactive"].includes(status)) {
      filter.status = status;
    }

    const categories = await Category.find(filter).sort({ createdAt: -1 });
    res.json(categories);
  } catch (err) {
    next(err);
  }
};

// @route GET /api/rentals/categories/:id
// @desc Retrieve single rental category by ID
const getRentalCategoryById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const category = await Category.findOne({
      _id: id,
      $or: [
        { type: "rental" },
        {
          name: {
            $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i,
          },
        },
      ],
    });

    if (!category) {
      return res.status(404).json({ message: "Rental category not found" });
    }

    res.json(category);
  } catch (err) {
    next(err);
  }
};

// @route POST /api/rentals/categories
// @desc Create a rental category (Admin / Super Admin)
const createRentalCategory = async (req, res, next) => {
  try {
    const { name, description, image, status } = req.body;

    if (!name || (typeof name === "string" && !name.trim())) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const trimmedName = String(name).trim();
    const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const exists = await Category.findOne({
      name: { $regex: new RegExp(`^${escapedName}$`, "i") },
      type: "rental",
    });

    if (exists) {
      return res.status(400).json({
        message: "Rental category already exists",
      });
    }

    // Remove the obsolete legacy unique index if it exists.
    try {
      const indexes = await Category.collection.indexes();

      if (indexes.some((idx) => idx.name === "name_1")) {
        await Category.collection.dropIndex("name_1");
      }
    } catch (_) {
      // Continue if index inspection/removal is unavailable.
    }

    const categoryData = {
      name: trimmedName,
      description: description ? String(description).trim() : "",
      image: image ? String(image).trim() : "",
      type: "rental",
      status:
        status && ["Active", "Inactive"].includes(status)
          ? status
          : "Active",
    };

    try {
      const category = await Category.create(categoryData);
      return res.status(201).json(category);
    } catch (createErr) {
      if (
        createErr.code === 11000 &&
        createErr.keyPattern?.name &&
        !createErr.keyPattern?.type
      ) {
        try {
          const indexes = await Category.collection.indexes();

          if (indexes.some((idx) => idx.name === "name_1")) {
            await Category.collection.dropIndex("name_1");
          }

          const retryCategory = await Category.create(categoryData);
          return res.status(201).json(retryCategory);
        } catch (retryErr) {
          return next(retryErr);
        }
      }

      throw createErr;
    }
  } catch (err) {
    next(err);
  }
};

// @route PUT /api/rentals/categories/:id
// @desc Update a rental category (Admin / Super Admin)
const updateRentalCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const category = await Category.findOne({
      _id: id,
      $or: [
        { type: "rental" },
        {
          name: {
            $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i,
          },
        },
      ],
    });

    if (!category) {
      return res.status(404).json({ message: "Rental category not found" });
    }

    const { name, description, image, status } = req.body;
    const updateData = { type: "rental" };

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          message: "Category name cannot be empty",
        });
      }

      const trimmedName = name.trim();
      const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      const exists = await Category.findOne({
        _id: { $ne: id },
        name: { $regex: new RegExp(`^${escapedName}$`, "i") },
        type: "rental",
      });

      if (exists) {
        return res.status(400).json({
          message: "Rental category already exists",
        });
      }

      updateData.name = trimmedName;
    }

    if (description !== undefined) {
      updateData.description =
        typeof description === "string" ? description.trim() : "";
    }

    if (image !== undefined) {
      updateData.image = typeof image === "string" ? image.trim() : "";
    }

    if (status !== undefined) {
      if (!["Active", "Inactive"].includes(status)) {
        return res.status(400).json({
          message: "Status must be 'Active' or 'Inactive'",
        });
      }

      updateData.status = status;
    }

    if (Object.keys(updateData).length === 1) {
      return res.status(400).json({
        message: "No valid fields provided for update",
      });
    }

    // Remove the obsolete legacy unique index if it exists.
    try {
      const indexes = await Category.collection.indexes();

      if (indexes.some((idx) => idx.name === "name_1")) {
        await Category.collection.dropIndex("name_1");
      }
    } catch (_) {
      // Continue if index inspection/removal is unavailable.
    }

    try {
      const updated = await Category.findByIdAndUpdate(id, updateData, {
        new: true,
        runValidators: true,
      });

      return res.json(updated);
    } catch (updateErr) {
      if (
        updateErr.code === 11000 &&
        updateErr.keyPattern?.name &&
        !updateErr.keyPattern?.type
      ) {
        try {
          const indexes = await Category.collection.indexes();

          if (indexes.some((idx) => idx.name === "name_1")) {
            await Category.collection.dropIndex("name_1");
          }

          const retryUpdated = await Category.findByIdAndUpdate(
            id,
            updateData,
            {
              new: true,
              runValidators: true,
            }
          );

          return res.json(retryUpdated);
        } catch (retryErr) {
          return next(retryErr);
        }
      }

      throw updateErr;
    }
  } catch (err) {
    next(err);
  }
};

// @route DELETE /api/rentals/categories/:id
// @desc Delete a rental category safely (Admin / Super Admin)
const deleteRentalCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const category = await Category.findOne({
      _id: id,
      type: "rental",
    });

    if (!category) {
      return res.status(404).json({
        message: "Rental category not found",
      });
    }

    // Prevent deletion while rental products use this category.
    const rentalItemExists = await Product.exists({
      category: id,
      isRental: true,
    });

    if (rentalItemExists) {
      return res.status(409).json({
        message: "Cannot delete a rental category that still has rental items",
      });
    }

    await Category.findByIdAndDelete(id);

    res.json({
      message: "Rental category deleted successfully",
    });
  } catch (err) {
    next(err);
  }
};

// =========================================================
// RENTAL ITEMS MANAGEMENT
// =========================================================

// @route GET /api/rentals/items
// @desc List rental items with filtering, sorting, and pagination
const getRentalItems = async (req, res, next) => {
  try {
    const {
      category,
      search,
      minPrice,
      maxPrice,
      status,
      available,
      sort,
      page,
      limit,
    } = req.query;

    const filter = { isRental: true };

    if (category) {
      if (!isValidId(category)) {
        return res.status(400).json({
          message: "Invalid category ID",
        });
      }

      filter.category = category;
    }

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");

      filter.$or = [
        { name: { $regex: regex } },
        { description: { $regex: regex } },
      ];
    }

    if (status && ["Active", "Inactive", "Out of Stock"].includes(status)) {
      filter.status = status;
    }

    if (available !== undefined) {
      filter.available = available === "true" || available === true;
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};

      if (minPrice !== undefined) {
        const min = Number(minPrice);

        if (isNaN(min) || min < 0) {
          return res.status(400).json({
            message: "minPrice must be non-negative",
          });
        }

        filter.price.$gte = min;
      }

      if (maxPrice !== undefined) {
        const max = Number(maxPrice);

        if (isNaN(max) || max < 0) {
          return res.status(400).json({
            message: "maxPrice must be non-negative",
          });
        }

        filter.price.$lte = max;
      }
    }

    let sortOptions = { createdAt: -1 };

    if (sort === "price_asc") {
      sortOptions = { price: 1 };
    } else if (sort === "price_desc") {
      sortOptions = { price: -1 };
    } else if (sort === "newest") {
      sortOptions = { createdAt: -1 };
    }

    const hasPagination = page !== undefined || limit !== undefined;

    if (hasPagination) {
      const pageNum = Math.max(1, parseInt(page) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));
      const skip = (pageNum - 1) * limitNum;

      const [items, total] = await Promise.all([
        Product.find(filter)
          .populate("category", "name description image status")
          .sort(sortOptions)
          .skip(skip)
          .limit(limitNum),
        Product.countDocuments(filter),
      ]);

      return res.json({
        items,
        page: pageNum,
        totalPages: Math.ceil(total / limitNum),
        totalItems: total,
      });
    }

    const items = await Product.find(filter)
      .populate("category", "name description image status")
      .sort(sortOptions);

    res.json(items);
  } catch (err) {
    next(err);
  }
};

// @route GET /api/rentals/items/:id
// @desc Retrieve single rental item by ID
const getRentalItemById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: "Invalid rental item ID",
      });
    }

    const item = await Product.findOne({
      _id: id,
      isRental: true,
    }).populate("category", "name description image status");

    if (!item) {
      return res.status(404).json({
        message: "Rental item not found",
      });
    }

    res.json(item);
  } catch (err) {
    next(err);
  }
};

// @route POST /api/rentals/items
// @desc Create a rental item (Admin / Super Admin)
const createRentalItem = async (req, res, next) => {
  try {
    const {
      name,
      description,
      price,
      stock,
      category,
      material,
      weight,
      size,
      status,
      available,
    } = req.body;

    if (!name || price === undefined || !category) {
      return res.status(400).json({
        message: "Name, price, and category are required",
      });
    }

    if (!isValidId(category)) {
      return res.status(400).json({
        message: "Invalid category ID",
      });
    }

    const categoryDoc = await Category.findById(category);

    if (!categoryDoc) {
      return res.status(400).json({
        message: "Category does not exist",
      });
    }

    if (categoryDoc.type !== "rental") {
      return res.status(400).json({
        message: "Cannot assign a purchase category to a rental item",
      });
    }

    const numericPrice = Number(price);

    if (isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({
        message: "Price must be a non-negative number",
      });
    }

    const numericStock = stock !== undefined ? Number(stock) : 1;

    if (isNaN(numericStock) || numericStock < 0) {
      return res.status(400).json({
        message: "Stock must be a non-negative number",
      });
    }

    let isAvailableInput = true;

    if (available !== undefined) {
      if (available === true || available === "true") {
        isAvailableInput = true;
      } else if (available === false || available === "false") {
        isAvailableInput = false;
      } else {
        return res.status(400).json({
          message: "available must be true or false",
        });
      }
    }

    if (status && !["Active", "Inactive", "Out of Stock"].includes(status)) {
      return res.status(400).json({
        message: "Invalid item status",
      });
    }

    const uploadedFiles = (req.files || []).map((file) => ({
      url: file.path,
      publicId: file.filename,
    }));

    const initialStatus =
      numericStock === 0 ? "Out of Stock" : status || "Active";

    const initialAvailable =
      initialStatus === "Active" && numericStock > 0
        ? isAvailableInput
        : false;

    const item = await Product.create({
      name: String(name).trim(),
      description: description ? String(description).trim() : "",
      price: numericPrice,
      stock: numericStock,
      category,
      material: material ? String(material).trim() : "",
      weight: weight ? String(weight).trim() : "",
      size: size ? String(size).trim() : "",
      status: initialStatus,
      available: initialAvailable,
      images: uploadedFiles,
      isRental: true,
      createdBy: req.user ? req.user._id : undefined,
    });

    await item.populate("category", "name description image status");

    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
};

// @route PUT /api/rentals/items/:id
// @desc Update a rental item (Admin / Super Admin)
const updateRentalItem = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: "Invalid rental item ID",
      });
    }

    const existingItem = await Product.findOne({
      _id: id,
      isRental: true,
    });

    if (!existingItem) {
      return res.status(404).json({
        message: "Rental item not found",
      });
    }

    const {
      name,
      description,
      price,
      stock,
      category,
      material,
      weight,
      size,
      status,
      available,
    } = req.body;

    const updateData = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          message: "Name cannot be empty",
        });
      }

      updateData.name = name.trim();
    }

    if (description !== undefined) {
      updateData.description =
        typeof description === "string" ? description.trim() : "";
    }

    if (material !== undefined) {
      updateData.material =
        typeof material === "string" ? material.trim() : "";
    }

    if (weight !== undefined) {
      updateData.weight = String(weight).trim();
    }

    if (size !== undefined) {
      updateData.size = String(size).trim();
    }

    if (category !== undefined) {
      if (!isValidId(category)) {
        return res.status(400).json({
          message: "Invalid category ID",
        });
      }

      const categoryDoc = await Category.findById(category);

      if (!categoryDoc) {
        return res.status(400).json({
          message: "Category does not exist",
        });
      }

      if (categoryDoc.type !== "rental") {
        return res.status(400).json({
          message: "Cannot assign a purchase category to a rental item",
        });
      }

      updateData.category = category;
    }

    if (price !== undefined) {
      const numericPrice = Number(price);

      if (!Number.isFinite(numericPrice) || numericPrice < 0) {
        return res.status(400).json({
          message: "Price must be a non-negative number",
        });
      }

      updateData.price = numericPrice;
    }

    if (stock !== undefined) {
      const numericStock = Number(stock);

      if (!Number.isFinite(numericStock) || numericStock < 0) {
        return res.status(400).json({
          message: "Stock must be a non-negative number",
        });
      }

      updateData.stock = numericStock;
    }

    let parsedAvailable;

    if (available !== undefined) {
      if (available === true || available === "true") {
        parsedAvailable = true;
      } else if (available === false || available === "false") {
        parsedAvailable = false;
      } else {
        return res.status(400).json({
          message: "available must be true or false",
        });
      }
    }

    if (status !== undefined) {
      if (!["Active", "Inactive", "Out of Stock"].includes(status)) {
        return res.status(400).json({
          message: "Invalid item status",
        });
      }
    }

    // Determine target stock, status, and availability consistently.
    const targetStock =
      updateData.stock !== undefined
        ? updateData.stock
        : existingItem.stock;

    let targetStatus;

    if (targetStock === 0) {
      targetStatus = "Out of Stock";
    } else if (status !== undefined) {
      targetStatus = status;
    } else if (existingItem.status === "Out of Stock" && targetStock > 0) {
      targetStatus = "Active";
    } else {
      targetStatus = existingItem.status;
    }

    updateData.status = targetStatus;

    const desiredAvailable =
      parsedAvailable !== undefined
        ? parsedAvailable
        : existingItem.available;

    if (
      targetStock === 0 ||
      targetStatus === "Inactive" ||
      targetStatus === "Out of Stock"
    ) {
      updateData.available = false;
    } else {
      updateData.available = desiredAvailable;
    }

    if (req.files && req.files.length > 0) {
      const uploadedFiles = req.files.map((file) => ({
        url: file.path,
        publicId: file.filename,
      }));

      updateData.images = uploadedFiles;
    }

    const updated = await Product.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    }).populate("category", "name description image status");

    res.json(updated);
  } catch (err) {
    next(err);
  }
};

// @route DELETE /api/rentals/items/:id
// @desc Delete a rental item safely (Admin / Super Admin)
const deleteRentalItem = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        message: "Invalid rental item ID",
      });
    }

    const item = await Product.findOne({
      _id: id,
      isRental: true,
    });

    if (!item) {
      return res.status(404).json({
        message: "Rental item not found",
      });
    }

    // Prevent deletion when active or pending bookings exist.
    const hasBookings = await Rental.exists({
      productId: id,
      status: {
        $in: ["Pending", "Approved", "Active", "Overdue"],
      },
    });

    if (hasBookings) {
      return res.status(409).json({
        message: "Cannot delete rental item with active or pending bookings",
      });
    }

    await Product.findByIdAndDelete(id);

    res.json({
      message: "Rental item deleted successfully",
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getRentalCategories,
  getRentalCategoryById,
  createRentalCategory,
  updateRentalCategory,
  deleteRentalCategory,
  getRentalItems,
  getRentalItemById,
  createRentalItem,
  updateRentalItem,
  deleteRentalItem,
};