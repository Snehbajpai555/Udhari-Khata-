import express from "express";
import { z } from "zod";
import Transaction from "../models/Transaction.js";
import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";
import StockMovement from "../models/StockMovement.js";
import { requireAuth, requireShop, requireRole, requirePermission } from "../middlewares/auth.js";
import { PRODUCT_UNITS } from "../utils/productUnits.js";
import {
  createCredit,
  createPayment,
  createSale,
  createPurchase,
  createReturn,
  createExpense,
  createSupplierPayment,
  updateTransactionMetadata,
  reverseTransaction,
  deleteTransaction,
} from "../services/ledgerService.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("transactions"));

const paise = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const paymentMethod = z.enum(["Cash", "UPI", "Bank", "Cheque", "Credit"]);
const receiptMethod = z.enum(["Cash", "UPI", "Bank", "Cheque"]);
const idempotencyKeySchema = z.string().trim().min(1).max(120).optional();
const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().finite().positive().max(1000000000),
  unit: z.enum(PRODUCT_UNITS).optional(),
  unitPricePaise: paise.optional(),
  gstPercent: z.number().min(0).max(100).multipleOf(0.01).optional().default(0),
});

function getIdempotencyKey(req, res) {
  const parsed = idempotencyKeySchema.safeParse(req.headers["idempotency-key"]);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Idempotency-Key must be between 1 and 120 characters." });
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed.data || null };
}

async function handleError(res, next, error) {
  if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
  return next(error);
}

/**
 * Synchronises payment state when a sale type is changed.
 * Cash Sale: the full amount is considered paid, outstanding is zero.
 * Credit Given: no amount is considered paid, the full amount is outstanding.
 */
async function applySaleTypeChange({ shopId, transactionId, newType }) {
  const transaction = await Transaction.findOne({ _id: transactionId, shop: shopId });
  if (!transaction) {
    const error = new Error("Transaction not found.");
    error.statusCode = 404;
    throw error;
  }

  if (transaction.type === newType) return transaction;

  const allowedTransition =
    (transaction.type === "Cash Sale" && newType === "Credit Given") ||
    (transaction.type === "Credit Given" && newType === "Cash Sale");

  if (!allowedTransition) {
    const error = new Error("Type can only be changed between Cash Sale and Credit Given.");
    error.statusCode = 400;
    throw error;
  }

  // A sale with a recorded return cannot change type, because the return
  // is already linked to the original payment state.
  if ((transaction.returnedPaise || 0) > 0) {
    const error = new Error("Type cannot be changed after a return has been recorded.");
    error.statusCode = 400;
    throw error;
  }

  transaction.type = newType;

  if (newType === "Credit Given") {
    // Credit sale: nothing is paid yet, the full amount becomes outstanding.
    transaction.amountPaidPaise = 0;
    await transaction.save();
    await Invoice.updateMany(
      { shop: shopId, transaction: transaction._id },
      { $set: { amountPaidPaise: 0 } }
    );
    // Remove the automatic cash payment created for the Cash Sale, if present.
    // Manual payments recorded separately are preserved.
    await Payment.deleteMany({
      shop: shopId,
      transaction: transaction._id,
      description: { $regex: /^Cash Sale/i },
    });
  }

  if (newType === "Cash Sale") {
    // Cash sale: the full amount is paid, outstanding becomes zero.
    transaction.amountPaidPaise = transaction.amountPaise;
    await transaction.save();
    await Invoice.updateMany(
      { shop: shopId, transaction: transaction._id },
      { $set: { amountPaidPaise: transaction.amountPaise } }
    );
  }

  return transaction;
}

router.get("/", async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const query = { shop: req.shopId };
    if (req.query.type) query.type = req.query.type;
    if (req.query.status) query.status = req.query.status;
    if (req.query.from || req.query.to) {
      query.transactionDate = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Invalid from date." });
        query.transactionDate.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ success: false, message: "Invalid to date." });
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to))) to.setHours(23, 59, 59, 999);
        query.transactionDate.$lte = to;
      }
    }
    const [items, total] = await Promise.all([
      Transaction.find(query)
        .populate("customer supplier")
        .populate("businessOperation", "partyName title")
        .sort({ transactionDate: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Transaction.countDocuments(query),
    ]);
    const detailTransactionIds = [
      ...items.map((item) => item._id),
      ...items.filter((item) => item.type === "Reversal" && item.reversalOf).map((item) => item.reversalOf),
    ];
    const [invoices, purchaseMovements, returnTransactions, payments] = await Promise.all([
      Invoice.find({ shop: req.shopId, transaction: { $in: detailTransactionIds } })
        .select("transaction items subtotalPaise gstPaise totalPaise amountPaidPaise returnedPaise")
        .populate("items.product", "name unit")
        .lean(),
      StockMovement.find({
        shop: req.shopId,
        transaction: { $in: detailTransactionIds },
        type: "Purchase",
      })
        .select("transaction product productName quantity returnedQuantity unitCostPaise")
        .populate("product", "name unit")
        .lean(),
      Transaction.find({
        shop: req.shopId,
        _id: { $in: detailTransactionIds },
        type: { $in: ["Sales Return", "Purchase Return"] },
      }).select("_id items").lean(),
      Payment.find({
        shop: req.shopId,
        transaction: { $in: items.map((item) => item._id) },
      }).select("transaction allocations").populate("allocations.invoice", "reference").lean(),
    ]);
    const invoiceItemsByTransaction = new Map(invoices.map((invoice) => [
      String(invoice.transaction),
      invoice.items.map((item, lineIndex) => ({
        lineIndex,
        productId: String(item.product?._id || item.product),
        name: item.name || item.product?.name || "Item",
        quantity: item.quantity,
        unit: item.unit || item.product?.unit || "piece",
        returnableQuantity: item.quantity - (item.returnedQuantity || 0),
        returnedQuantity: item.returnedQuantity || 0,
        unitPricePaise: item.unitPricePaise,
        gstPercent: item.gstPercent || 0,
        gstPaise: item.gstPaise || 0,
        lineTotalPaise: item.lineTotalPaise,
        returnedPaise: item.returnedPaise || 0,
      })),
    ]));
    const invoicesByTransaction = new Map(invoices.map((invoice) => [
      String(invoice.transaction),
      invoice,
    ]));
    const returnItemsByTransaction = new Map(returnTransactions.map((transaction) => [
      String(transaction._id),
      transaction.items,
    ]));
    const allocationsByTransaction = new Map(payments.map((payment) => [
      String(payment.transaction),
      (payment.allocations || []).map((allocation) => ({
        reference: allocation.invoice?.reference || "Invoice",
        amountPaise: allocation.amountPaise,
      })),
    ]));
    const purchaseItemsByTransaction = new Map();
    for (const movement of purchaseMovements) {
      const key = String(movement.transaction);
      const transactionItems = purchaseItemsByTransaction.get(key) || [];
      transactionItems.push({
        productId: String(movement.product?._id || movement.product),
        name: movement.productName || movement.product?.name || "Item",
        quantity: movement.quantity,
        unit: movement.product?.unit || "piece",
        returnableQuantity: movement.quantity - (movement.returnedQuantity || 0),
        unitPricePaise: movement.unitCostPaise || 0,
        lineTotalPaise: Math.round(movement.quantity * (movement.unitCostPaise || 0)),
      });
      purchaseItemsByTransaction.set(key, transactionItems);
    }
    const data = items.map((item) => {
      const detailTransactionId = String(
        item.type === "Reversal" && item.reversalOf ? item.reversalOf : item._id,
      );
      const storedPurchaseItems = item.type === "Purchase" && item.items?.length
        ? item.items.map((purchaseItem) => {
          const fallback = (purchaseItemsByTransaction.get(detailTransactionId) || [])
            .find((entry) => entry.productId === String(purchaseItem.product));
          return {
            lineIndex: null,
            productId: String(purchaseItem.product),
            name: purchaseItem.name || fallback?.name || "Item",
            quantity: purchaseItem.quantity,
            unit: purchaseItem.unit || fallback?.unit || "piece",
            returnableQuantity: fallback?.returnableQuantity ?? purchaseItem.quantity,
            returnedQuantity: purchaseItem.quantity - (fallback?.returnableQuantity ?? purchaseItem.quantity),
            unitPricePaise: purchaseItem.unitPricePaise || 0,
            gstPercent: purchaseItem.gstPercent || 0,
            gstPaise: purchaseItem.gstPaise || 0,
            lineTotalPaise: purchaseItem.lineTotalPaise || 0,
          };
        })
        : null;
      const invoice = invoicesByTransaction.get(detailTransactionId);
      return {
        ...item,
        supplierName: item.supplierName || item.supplier?.name || "",
        invoiceSummary: (item.type === "Cash Sale" || item.type === "Credit Given") && invoice
          ? {
            subtotalPaise: invoice.subtotalPaise,
            gstPaise: invoice.gstPaise || 0,
            totalPaise: invoice.totalPaise,
            amountPaidPaise: invoice.amountPaidPaise || 0,
            balancePaise: Math.max(invoice.totalPaise - (invoice.returnedPaise || 0) - (invoice.amountPaidPaise || 0), 0),
          }
          : null,
        allocations: allocationsByTransaction.get(String(item._id)) || [],
        items: returnItemsByTransaction.get(detailTransactionId)?.length
          ? returnItemsByTransaction.get(detailTransactionId)
          : invoiceItemsByTransaction.get(detailTransactionId)
          || storedPurchaseItems
          || purchaseItemsByTransaction.get(detailTransactionId)
          || item.items
          || [],
      };
    });
    return res.json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    return next(error);
  }
});

router.post("/credit", requireRole("Owner", "Manager", "Staff"), async (req, res, next) => {
  const schema = z.object({
    customerId: z.string().min(1),
    amountPaise: paise.min(1),
    paymentMethod: paymentMethod.optional(),
    description: z.string().trim().max(300).optional().default(""),
    transactionDate: z.string().datetime({ offset: true }).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid credit transaction.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createCredit({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/payment", requireRole("Owner", "Manager", "Staff"), async (req, res, next) => {
  const schema = z.object({
    customerId: z.string().min(1),
    amountPaise: paise.min(1),
    paymentMethod: receiptMethod.optional(),
    allocations: z.array(z.object({
      invoiceId: z.string().regex(/^[a-f\d]{24}$/i),
      amountPaise: paise.min(1),
    })).max(100).optional(),
    description: z.string().trim().max(300).optional().default(""),
    transactionDate: z.string().datetime({ offset: true }).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid payment.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createPayment({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/sale", requireRole("Owner", "Manager", "Staff"), async (req, res, next) => {
  const schema = z.object({
    customerId: z.string().optional(),
    amountPaidPaise: paise,
    paymentMethod: paymentMethod.optional(),
    items: z.array(saleItemSchema).min(1).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid sale.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createSale({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/purchase", requireRole("Owner", "Manager"), async (req, res, next) => {
  const schema = z.object({
    supplierId: z.string().min(1),
    amountPaidPaise: paise,
    paymentMethod: paymentMethod.optional(),
    items: z.array(z.object({
      productId: z.string().min(1),
      quantity: z.number().finite().positive().max(1000000000),
      unit: z.enum(PRODUCT_UNITS).optional(),
      gstPercent: z.number().min(0).max(100).multipleOf(0.01).optional().default(0),
    })).min(1).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid purchase.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createPurchase({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/expense", requireRole("Owner", "Manager", "Staff"), async (req, res, next) => {
  const schema = z.object({
    category: z.string().trim().min(1).max(80),
    amountPaise: paise.min(1),
    paymentMethod: z.enum(["Cash", "UPI", "Bank", "Cheque"]),
    description: z.string().trim().max(300).optional().default(""),
    expenseDate: z.string().datetime({ offset: true }).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid expense.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createExpense({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/supplier-payment", requireRole("Owner", "Manager"), async (req, res, next) => {
  const schema = z.object({
    supplierId: z.string().min(1),
    amountPaise: paise.min(1),
    paymentMethod: z.enum(["Cash", "UPI", "Bank", "Cheque"]),
    description: z.string().trim().max(300).optional().default(""),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid supplier payment.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createSupplierPayment({
      shopId: req.shopId,
      actorId: req.userId,
      ipAddress: req.ip,
      idempotencyKey: idempotency.value,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.patch("/:id", requireRole("Owner", "Manager"), async (req, res, next) => {
  const parsed = z.object({
    transactionDate: z.string().datetime({ offset: true }),
    description: z.string().trim().max(300),
    type: z.enum(["Cash Sale", "Credit Given"]).optional(),
    items: z.array(z.object({
      productId: z.string().regex(/^[a-f\d]{24}$/i),
      quantity: z.number().finite().positive().max(1000000000),
      unit: z.enum(PRODUCT_UNITS).optional(),
      unitPricePaise: paise,
      gstPercent: z.number().min(0).max(100).multipleOf(0.01).default(0),
    })).min(1).max(100).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid date, description, and bill items.", errors: parsed.error.flatten() });
  try {
    const { type, ...metadata } = parsed.data;
    const data = await updateTransactionMetadata({
      shopId: req.shopId,
      actorId: req.userId,
      transactionId: req.params.id,
      ipAddress: req.ip,
      ...metadata,
    });
    if (type) {
      await applySaleTypeChange({
        shopId: req.shopId,
        transactionId: req.params.id,
        newType: type,
      });
    }
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/:id/return", requireRole("Owner", "Manager"), async (req, res, next) => {
  const parsed = z.object({
    items: z.array(z.object({
      lineIndex: z.number().int().nonnegative().optional(),
      productId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
      quantity: z.number().finite().positive().max(1000000000),
    }).refine((item) => (item.lineIndex !== undefined) !== (item.productId !== undefined))).min(1).max(100),
    paymentMethod: receiptMethod.optional().default("Cash"),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid return.", errors: parsed.error.flatten() });
  const idempotency = getIdempotencyKey(req, res);
  if (!idempotency.valid) return;
  try {
    const data = await createReturn({
      shopId: req.shopId,
      actorId: req.userId,
      transactionId: req.params.id,
      idempotencyKey: idempotency.value,
      ipAddress: req.ip,
      ...parsed.data,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.post("/:id/reverse", requireRole("Owner", "Manager"), async (req, res, next) => {
  try {
    const data = await reverseTransaction({
      shopId: req.shopId,
      actorId: req.userId,
      transactionId: req.params.id,
      ipAddress: req.ip,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

router.delete("/:id", requireRole("Owner", "Manager"), async (req, res, next) => {
  try {
    const data = await deleteTransaction({
      shopId: req.shopId,
      actorId: req.userId,
      transactionId: req.params.id,
      ipAddress: req.ip,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, next, error);
  }
});

export default router;