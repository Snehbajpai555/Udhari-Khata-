import mongoose from "mongoose";
import express from "express";
import { z } from "zod";
import BusinessOperation from "../models/BusinessOperation.js";
import Product from "../models/Product.js";
import Shop from "../models/Shop.js";
import StockMovement from "../models/StockMovement.js";
import Transaction from "../models/Transaction.js";
import { requireAuth, requirePermission, requireShop } from "../middlewares/auth.js";
import { getBusinessOperationType, BUSINESS_OPERATION_STATUSES } from "../config/businessTypes.js";
import { isValidUnitQuantity } from "../utils/productUnits.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("transactions"));

async function getShopBusinessType(shopId) {
  const shop = await Shop.findById(shopId).select("businessType").lean();
  return shop?.businessType || null;
}

function operationSchema(operationType, partial = false) {
  const statuses = BUSINESS_OPERATION_STATUSES[operationType];
  if (!statuses) return null;
  const fields = {
    title: z.string().trim().min(1).max(120),
    reference: z.string().trim().max(80),
    partyName: z.string().trim().max(120),
    location: z.string().trim().max(200),
    category: z.string().trim().max(80),
    productName: z.string().trim().max(120),
    productId: z.string().regex(/^[a-f\d]{24}$/i).or(z.literal("")),
    quantity: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
    unit: z.string().trim().max(30),
    materialName: z.string().trim().max(120),
    materialProductId: z.string().regex(/^[a-f\d]{24}$/i).or(z.literal("")),
    materialQuantity: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
    materialUnit: z.string().trim().max(30),
    amountPaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    paidPaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    commissionPaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    dueDate: z.string().date().or(z.literal("")),
    transactionDate: z.string().date(),
    paymentMethod: z.enum(["Cash", "UPI", "Bank", "Cheque"]),
    status: z.enum(statuses),
    notes: z.string().trim().max(1000),
  };
  if (partial) {
    return z.object(Object.fromEntries(
      Object.entries(fields).map(([key, schema]) => [key, schema.optional()]),
    ));
  }
  const defaults = {
    reference: "",
    partyName: "",
    location: "",
    category: "",
    productName: "",
    productId: "",
    quantity: 0,
    unit: "",
    materialName: "",
    materialProductId: "",
    materialQuantity: 0,
    materialUnit: "",
    amountPaise: 0,
    paidPaise: 0,
    commissionPaise: 0,
    dueDate: "",
    transactionDate: new Date().toISOString().slice(0, 10),
    paymentMethod: "Cash",
    notes: "",
  };
  return z.object(Object.fromEntries(
    Object.entries(fields).map(([key, schema]) => [
      key,
      Object.prototype.hasOwnProperty.call(defaults, key) ? schema.default(defaults[key]) : schema,
    ]),
  ));
}

function validateOperationFields(operationType, data) {
  const paymentLimitPaise = operationType === "affiliate-order" ? data.commissionPaise : data.amountPaise;
  if (data.paidPaise > paymentLimitPaise) {
    return "Recorded paid amount cannot exceed the operation amount.";
  }
  if (data.commissionPaise > data.amountPaise && operationType === "affiliate-order") {
    return "Commission cannot exceed the order value.";
  }
  if (["production", "supply"].includes(operationType) && (!data.productId || data.quantity <= 0)) {
    return "Enter a product and a quantity greater than zero.";
  }
  if (operationType === "warehouse" && !data.location) {
    return "Enter the warehouse location.";
  }
  if (operationType === "resource" && !data.category) {
    return "Choose a resource category.";
  }
  if (operationType === "project" && (!data.partyName || data.amountPaise <= 0)) {
    return "Enter the client and project amount.";
  }
  if (operationType === "production" && (data.materialProductId || data.materialQuantity > 0) &&
    (!data.materialProductId || data.materialQuantity <= 0)) {
    return "Select a raw material and enter a quantity greater than zero.";
  }
  return null;
}

function operationError(message, statusCode = 422) {
  return Object.assign(new Error(message), { statusCode });
}

function requireInventoryPermission(req, res, operationType) {
  if (["production", "supply"].includes(operationType) && req.staff?.permissions?.inventory !== true) {
    res.status(403).json({ success: false, message: "Inventory permission is required for stock workflows." });
    return false;
  }
  return true;
}

async function getStockPosting(operationType, data, shopId, session) {
  if (!["production", "supply"].includes(operationType)) return [];

  const product = await Product.findOne({
    _id: data.productId,
    shop: shopId,
    active: true,
  }).session(session);
  if (!product) throw operationError("The selected inventory product was not found in this shop.", 404);
  if (!isValidUnitQuantity(data.quantity, product.unit || "piece")) {
    throw operationError(`Quantity must match the ${product.unit || "piece"} unit for ${product.name}.`);
  }
  data.productName = product.name;
  data.unit = product.unit || "piece";

  const quantities = new Map([[String(product._id), data.quantity]]);
  if (operationType === "production" && data.materialProductId) {
    const material = await Product.findOne({
      _id: data.materialProductId,
      shop: shopId,
      active: true,
    }).session(session);
    if (!material) throw operationError("The selected raw material was not found in this shop.", 404);
    if (!isValidUnitQuantity(data.materialQuantity, material.unit || "piece")) {
      throw operationError(`Quantity must match the ${material.unit || "piece"} unit for ${material.name}.`);
    }
    data.materialName = material.name;
    data.materialUnit = material.unit || "piece";
    const materialId = String(material._id);
    quantities.set(materialId, (quantities.get(materialId) || 0) - data.materialQuantity);
  } else if (data.materialQuantity > 0) {
    throw operationError("Select the raw material product to consume.");
  }

  const completed = operationType === "production"
    ? data.status === "Completed"
    : data.status === "Delivered";
  if (!completed) return [];
  return [...quantities.entries()]
    .filter(([, quantity]) => quantity !== 0)
    .map(([productId, quantity]) => ({ product: productId, quantity }));
}

async function applyStockPosting({ operation, desiredPosting, shopId, actorId, session }) {
  const previous = new Map((operation.stockPosting || []).map((item) => [
    String(item.product),
    item.quantity,
  ]));
  const desired = new Map(desiredPosting.map((item) => [String(item.product), item.quantity]));
  const productIds = new Set([...previous.keys(), ...desired.keys()]);

  for (const productId of productIds) {
    const delta = (desired.get(productId) || 0) - (previous.get(productId) || 0);
    if (delta === 0) continue;
    const product = await Product.findOne({ _id: productId, shop: shopId }).session(session);
    if (!product) throw operationError("A product linked to this operation no longer exists.", 404);
    if (!isValidUnitQuantity(Math.abs(delta), product.unit || "piece")) {
      throw operationError(`Stock change must match the ${product.unit || "piece"} unit for ${product.name}.`);
    }
    const nextStock = product.stock + delta;
    if (nextStock < -1e-9) {
      throw operationError(`Cannot reverse this stock posting because ${product.name} has since been used.`);
    }
    product.stock = Math.max(0, nextStock);
    await product.save({ session });
    await StockMovement.create([{
      shop: shopId,
      product: product._id,
      type: delta > 0 ? "Stock In" : "Stock Out",
      quantity: delta,
      balanceAfter: product.stock,
      productName: product.name,
      unitCostPaise: product.purchasePricePaise,
      reason: `Business operation: ${operation.title}`,
      createdBy: actorId,
    }], { session });
  }

  operation.stockPosting = desiredPosting;
}

async function syncBusinessReceipt({ operation, operationType, data, shopId, actorId, session }) {
  if (!["service-job", "affiliate-order", "project"].includes(operationType)) return;
  let transaction = operation.cashTransaction
    ? await Transaction.findOne({
      _id: operation.cashTransaction,
      shop: shopId,
      businessOperation: operation._id,
      type: "Business Receipt",
    }).session(session)
    : null;
  if (operation.cashTransaction && !transaction) {
    throw operationError("The cashbook entry linked to this operation could not be found.", 409);
  }
  if (!transaction && data.paidPaise === 0) return;

  const transactionDate = data.transactionDate instanceof Date
    ? data.transactionDate
    : new Date(`${data.transactionDate}T00:00:00.000Z`);
  const description = `Business receipt: ${data.title}${data.partyName ? ` — ${data.partyName}` : ""}`;
  if (transaction) {
    transaction.amountPaise = data.paidPaise;
    transaction.amountPaidPaise = data.paidPaise;
    transaction.paymentMethod = data.paymentMethod;
    transaction.transactionDate = transactionDate;
    transaction.description = description;
    transaction.status = data.paidPaise > 0 ? "Completed" : "Reversed";
    await transaction.save({ session });
    return;
  }

  const [created] = await Transaction.create([{
    shop: shopId,
    reference: `BIZ-${new mongoose.Types.ObjectId().toString()}`,
    type: "Business Receipt",
    businessOperation: operation._id,
    transactionDate,
    amountPaise: data.paidPaise,
    amountPaidPaise: data.paidPaise,
    paymentMethod: data.paymentMethod,
    description,
    createdBy: actorId,
  }], { session });
  operation.cashTransaction = created._id;
}

router.get("/", async (req, res, next) => {
  try {
    const businessType = await getShopBusinessType(req.shopId);
    const operationType = getBusinessOperationType(businessType);
    if (!operationType) {
      return res.status(404).json({ success: false, message: "No additional business workflow is configured for this shop type." });
    }
    if (!requireInventoryPermission(req, res, operationType)) return;
    const data = await BusinessOperation.find({ shop: req.shopId, operationType })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();
    return res.json({ success: true, operationType, data });
  } catch (error) {
    return next(error);
  }
});

router.post("/", async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const businessType = await getShopBusinessType(req.shopId);
    const operationType = getBusinessOperationType(businessType);
    if (!operationType) {
      return res.status(404).json({ success: false, message: "No additional business workflow is configured for this shop type." });
    }
    if (!requireInventoryPermission(req, res, operationType)) return;
    const parsed = operationSchema(operationType).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: "Check the business record fields and status." });
    }
    const validationMessage = validateOperationFields(operationType, parsed.data);
    if (validationMessage) {
      return res.status(400).json({ success: false, message: validationMessage });
    }
    let data;
    await session.withTransaction(async () => {
      [data] = await BusinessOperation.create([{
        ...parsed.data,
        productId: parsed.data.productId || null,
        materialProductId: parsed.data.materialProductId || null,
        dueDate: parsed.data.dueDate ? new Date(`${parsed.data.dueDate}T00:00:00.000Z`) : null,
        transactionDate: new Date(`${parsed.data.transactionDate}T00:00:00.000Z`),
        shop: req.shopId,
        businessType,
        operationType,
        createdBy: req.userId,
      }], { session });
      const desiredPosting = await getStockPosting(operationType, parsed.data, req.shopId, session);
      await applyStockPosting({
        operation: data,
        desiredPosting,
        shopId: req.shopId,
        actorId: req.userId,
        session,
      });
      data.productName = parsed.data.productName;
      data.unit = parsed.data.unit;
      data.materialName = parsed.data.materialName;
      data.materialUnit = parsed.data.materialUnit;
      await syncBusinessReceipt({
        operation: data,
        operationType,
        data: parsed.data,
        shopId: req.shopId,
        actorId: req.userId,
        session,
      });
      await data.save({ session });
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return next(error);
  } finally {
    await session.endSession();
  }
});

router.patch("/:id", async (req, res, next) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid business record ID." });
  }
  const session = await mongoose.startSession();
  try {
    const businessType = await getShopBusinessType(req.shopId);
    const operationType = getBusinessOperationType(businessType);
    if (!operationType) {
      return res.status(404).json({ success: false, message: "No additional business workflow is configured for this shop type." });
    }
    if (!requireInventoryPermission(req, res, operationType)) return;
    const parsed = operationSchema(operationType, true).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: "Check the business record fields and status." });
    }
    const updates = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined),
    );
    if (updates.productId !== undefined) updates.productId = updates.productId || null;
    if (updates.materialProductId !== undefined) updates.materialProductId = updates.materialProductId || null;
    let current;
    await session.withTransaction(async () => {
      current = await BusinessOperation.findOne({
        _id: req.params.id,
        shop: req.shopId,
        operationType,
      }).session(session);
      if (!current) throw operationError("Business record not found.", 404);
      const data = { ...current.toObject(), ...updates };
      const validationMessage = validateOperationFields(operationType, data);
      if (validationMessage) throw operationError(validationMessage, 400);
      Object.assign(current, updates);
      if (updates.dueDate !== undefined) {
        current.dueDate = updates.dueDate ? new Date(`${updates.dueDate}T00:00:00.000Z`) : null;
      }
      if (updates.transactionDate !== undefined) {
        current.transactionDate = new Date(`${updates.transactionDate}T00:00:00.000Z`);
      }
      const desiredPosting = await getStockPosting(operationType, data, req.shopId, session);
      await applyStockPosting({
        operation: current,
        desiredPosting,
        shopId: req.shopId,
        actorId: req.userId,
        session,
      });
      current.productName = data.productName;
      current.unit = data.unit;
      current.materialName = data.materialName;
      current.materialUnit = data.materialUnit;
      await syncBusinessReceipt({
        operation: current,
        operationType,
        data,
        shopId: req.shopId,
        actorId: req.userId,
        session,
      });
      await current.save({ session });
    });
    return res.json({ success: true, data: current });
  } catch (error) {
    if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return next(error);
  } finally {
    await session.endSession();
  }
});

export default router;
