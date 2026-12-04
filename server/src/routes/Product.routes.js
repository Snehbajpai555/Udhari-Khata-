import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import Product from "../models/Product.js";
import StockMovement from "../models/StockMovement.js";
import { requireAuth, requireShop, requireRole, requirePermission } from "../middlewares/auth.js";
import { PRODUCT_UNITS, isValidUnitQuantity } from "../utils/productUnits.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("inventory"));

const productSchema = z.object({
  name: z.string().trim().min(1).max(160),
  unit: z.enum(PRODUCT_UNITS).optional().default("piece"),
  category: z.string().trim().max(80).optional().default("General"),
  purchasePricePaise: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  sellingPricePaise: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  stock: z.number().finite().nonnegative().max(1000000000).optional().default(0),
  minimumStock: z.number().finite().nonnegative().max(1000000000).optional().default(0),
  expiryDate: z.string().datetime({ offset: true }).optional().nullable(),
});
const productUpdateSchema = productSchema.omit({ stock: true });

router.get("/", async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const query = { shop: req.shopId, active: true };
    if (req.query.search) query.$or = [
      { name: { $regex: String(req.query.search).trim(), $options: "i" } },
      { sku: { $regex: String(req.query.search).trim(), $options: "i" } },
    ];
    if (req.query.lowStock === "true") {
      query.$expr = { $lte: ["$stock", "$minimumStock"] };
    }
    const [items, total] = await Promise.all([
      Product.find(query).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      Product.countDocuments(query),
    ]);
    return res.json({ success: true, data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return next(error);
  }
});

router.post("/", requireRole("Owner", "Manager"), async (req, res, next) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid product.", errors: parsed.error.flatten() });
  if (!isValidUnitQuantity(parsed.data.stock, parsed.data.unit) ||
    !isValidUnitQuantity(parsed.data.minimumStock, parsed.data.unit)) {
    return res.status(400).json({ success: false, message: "Stock quantities must match the selected product unit." });
  }
  try {
    const product = await Product.create({
      shop: req.shopId,
      ...parsed.data,
      sku: `AUTO-${randomUUID()}`,
      expiryDate: parsed.data.expiryDate ? new Date(parsed.data.expiryDate) : null,
    });
    return res.status(201).json({ success: true, data: product });
  } catch (error) {
    return next(error);
  }
});

router.patch("/:id", requireRole("Owner", "Manager"), async (req, res, next) => {
  const parsed = productUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid product.", errors: parsed.error.flatten() });
  if (!isValidUnitQuantity(parsed.data.minimumStock, parsed.data.unit)) {
    return res.status(400).json({ success: false, message: "Minimum stock must match the selected product unit." });
  }
  try {
    const existing = await Product.findOne({ _id: req.params.id, shop: req.shopId, active: true });
    if (!existing) return res.status(404).json({ success: false, message: "Product not found." });
    if (parsed.data.unit !== (existing.unit || "piece")) {
      return res.status(422).json({ success: false, message: "A product's unit cannot be changed after it is created." });
    }
    const update = { ...parsed.data };
    if (update.expiryDate !== undefined) {
      update.expiryDate = update.expiryDate ? new Date(update.expiryDate) : null;
    }
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, shop: req.shopId, active: true },
      update,
      { returnDocument: "after", runValidators: true },
    );
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });
    return res.json({ success: true, data: product });
  } catch (error) {
    return next(error);
  }
});

router.post("/:id/adjust", requireRole("Owner", "Manager"), async (req, res, next) => {
  const parsed = z.object({
    quantity: z.number().finite().min(-1000000000).max(1000000000).refine((quantity) => quantity !== 0),
    reason: z.string().trim().max(300).optional().default("Stock adjustment"),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid stock adjustment.", errors: parsed.error.flatten() });
  const session = await Product.startSession();
  try {
    let product;
    await session.withTransaction(async () => {
      product = await Product.findOne({ _id: req.params.id, shop: req.shopId, active: true }).session(session);
      if (!product) throw Object.assign(new Error("Product not found."), { statusCode: 404 });
      if (!isValidUnitQuantity(Math.abs(parsed.data.quantity), product.unit || "piece")) {
        throw Object.assign(new Error("Adjustment quantity must match the product unit."), { statusCode: 422 });
      }
      const nextStock = product.stock + parsed.data.quantity;
      if (nextStock < -1e-9) throw Object.assign(new Error("Adjustment would produce negative stock."), { statusCode: 422 });
      product.stock = Math.max(0, nextStock);
      await product.save({ session });
      await StockMovement.create([{
        shop: req.shopId,
        product: product._id,
        type: "Adjustment",
        quantity: parsed.data.quantity,
        balanceAfter: product.stock,
        unitCostPaise: product.purchasePricePaise,
        reason: parsed.data.reason,
        createdBy: req.userId,
      }], { session });
    });
    return res.json({ success: true, data: product });
  } catch (error) {
    if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return next(error);
  } finally {
    await session.endSession();
  }
});

export default router;
