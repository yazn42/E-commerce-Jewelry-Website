const mongoose = require("mongoose");
const Category = require("../models/Category");
const Product = require("../models/Product");

// @route  GET /api/categories
const getCategories = async (req, res, next) => {
  try {
    const { status, type } = req.query;
    const filter = {};
    if (status && ["Active", "Inactive"].includes(status)) {
      filter.status = status;
    }

    const cleanType = type ? String(type).trim().toLowerCase() : null;

    if (cleanType === "rental") {
      filter.$or = [
        { type: "rental" },
        { name: { $regex: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i } },
      ];
    } else if (cleanType === "product") {
      filter.type = { $ne: "rental" };
      filter.name = { $not: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i };
    } else if (cleanType === "all") {
      // Return all categories across both product and rental
    } else {
      // Default to product categories: exclude rental categories and known rental collections
      filter.type = { $ne: "rental" };
      filter.name = { $not: /^(party\s*wear|bridal\s*sets?|bridal\s*jewellery|rentals?)$/i };
    }

    // Proactively self-heal Party Wear in the database if it doesn't have type: 'rental'
    Category.updateOne(
      { name: { $regex: /^party\s*wear$/i }, type: { $ne: "rental" } },
      { $set: { type: "rental" } }
    ).exec().catch(() => {});

    const categories = await Category.find(filter).sort({ createdAt: -1 });
    res.json(categories);
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/categories/:id
const getCategoryById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }
    const category = await Category.findById(req.params.id);
    if (!category) return res.status(404).json({ message: "Category not found" });
    res.json(category);
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/categories
const createCategory = async (req, res, next) => {
  try {
    const { name, description, image, status, type } = req.body;
    if (!name || (typeof name === "string" && !name.trim())) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const trimmedName = String(name).trim();
    const cleanType = type ? String(type).trim().toLowerCase() : "";
    const isPartyWear = /^party\s*wear$/i.test(trimmedName);
    const categoryType = cleanType === "rental" || isPartyWear ? "rental" : "product";

    const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exists = await Category.findOne({
      name: { $regex: new RegExp(`^${escapedName}$`, "i") },
      type: categoryType,
    });
    if (exists) {
      return res.status(400).json({
        message: `Category already exists in ${categoryType === "rental" ? "rental" : "product"} section`,
      });
    }

    // Drop obsolete legacy name_1 unique index if present in MongoDB
    try {
      const indexes = await Category.collection.indexes();
      if (indexes.some((idx) => idx.name === "name_1")) {
        await Category.collection.dropIndex("name_1");
      }
    } catch (_) {}

    const categoryData = {
      name: trimmedName,
      description: description || "",
      image: image || "",
      type: categoryType,
      status: status && ["Active", "Inactive"].includes(status) ? status : "Active",
    };

    try {
      const category = await Category.create(categoryData);
      return res.status(201).json(category);
    } catch (createErr) {
      // If legacy name_1 index caused duplicate key, drop it and retry
      if (createErr.code === 11000 && createErr.keyPattern?.name && !createErr.keyPattern?.type) {
        try {
          await Category.collection.dropIndex("name_1");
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

// @route  PUT /api/categories/:id
const updateCategory = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const existingCategory = await Category.findById(req.params.id);
    if (!existingCategory) return res.status(404).json({ message: "Category not found" });

    // Whitelist only safe, updatable fields — never pass raw req.body to DB
    const { name, description, image, status, type } = req.body;
    const updateData = {};

    let targetType = existingCategory.type || "product";
    if (type !== undefined) {
      const cleanType = String(type).trim().toLowerCase();
      if (["product", "rental"].includes(cleanType)) {
        targetType = cleanType;
        updateData.type = cleanType;
      }
    }

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ message: "Category name cannot be empty" });
      }
      const trimmedName = name.trim();
      const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const exists = await Category.findOne({
        _id: { $ne: req.params.id },
        name: { $regex: new RegExp(`^${escapedName}$`, "i") },
        type: targetType,
      });
      if (exists) {
        return res.status(400).json({
          message: `Category already exists in ${targetType === "rental" ? "rental" : "product"} section`,
        });
      }
      updateData.name = trimmedName;
    }

    if (description !== undefined) updateData.description = description;
    if (image !== undefined) updateData.image = image;
    if (type !== undefined && ["product", "rental"].includes(type)) {
      updateData.type = type;
    }

    if (status !== undefined) {
      if (!["Active", "Inactive"].includes(status)) {
        return res.status(400).json({ message: "Status must be 'Active' or 'Inactive'" });
      }
      updateData.status = status;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: "No valid fields provided for update" });
    }

    // Drop obsolete legacy name_1 unique index if present in MongoDB
    try {
      const indexes = await Category.collection.indexes();
      if (indexes.some((idx) => idx.name === "name_1")) {
        await Category.collection.dropIndex("name_1");
      }
    } catch (_) {}

    try {
      const category = await Category.findByIdAndUpdate(req.params.id, updateData, {
        new: true,
        runValidators: true,
      });
      return res.json(category);
    } catch (updateErr) {
      if (updateErr.code === 11000 && updateErr.keyPattern?.name && !updateErr.keyPattern?.type) {
        try {
          await Category.collection.dropIndex("name_1");
          const retryCategory = await Category.findByIdAndUpdate(req.params.id, updateData, {
            new: true,
            runValidators: true,
          });
          return res.json(retryCategory);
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


// @route  PATCH /api/categories/:id/status
// @desc   Activate or deactivate category (Admin / Super Admin)
const updateCategoryStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    if (!status || !["Active", "Inactive"].includes(status)) {
      return res.status(400).json({ message: "Status must be 'Active' or 'Inactive'" });
    }

    const category = await Category.findById(id);
    if (!category) return res.status(404).json({ message: "Category not found" });

    category.status = status;
    await category.save();

    res.json({ message: `Category ${status === "Active" ? "activated" : "deactivated"} successfully`, category });
  } catch (err) {
    next(err);
  }
};

// @route  DELETE /api/categories/:id
const deleteCategory = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }
    const productExists = await Product.exists({ category: req.params.id });
    if (productExists) {
      return res.status(409).json({ message: "Cannot delete a category that still has products" });
    }
    const category = await Category.findByIdAndDelete(req.params.id);
    if (!category) return res.status(404).json({ message: "Category not found" });
    res.json({ message: "Category deleted" });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  updateCategoryStatus,
  deleteCategory,
};
