import express from "express";
import { z } from "zod";
import Customer from "../models/Customer.js";
import Invoice from "../models/Invoice.js";
import Product from "../models/Product.js";
import Supplier from "../models/Supplier.js";
import StockMovement from "../models/StockMovement.js";
import Transaction from "../models/Transaction.js";
import { requireAuth, requireShop, requirePermission } from "../middlewares/auth.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("reports"));

router.get("/details", async (req, res, next) => {
  const parsedType = z.enum([
    "customer-outstanding",
    "supplier-outstanding",
    "inventory-valuation",
    "product-performance",
  ]).safeParse(req.query.type);
  if (!parsedType.success) {
    return res.status(400).json({ success: false, message: "Choose a supported report detail type." });
  }
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
    if (parsedType.data === "customer-outstanding" || parsedType.data === "supplier-outstanding") {
      const Model = parsedType.data === "customer-outstanding" ? Customer : Supplier;
      const filter = { shop: req.shopId, active: true, outstandingPaise: { $gt: 0 } };
      const [items, total] = await Promise.all([
        Model.find(filter)
          .select("name phone email outstandingPaise")
          .sort({ outstandingPaise: -1, name: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Model.countDocuments(filter),
      ]);
      return res.json({
        success: true,
        data: items,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    }

    if (parsedType.data === "inventory-valuation") {
      const filter = { shop: req.shopId, active: true };
      const [products, total] = await Promise.all([
        Product.find(filter)
          .select("name sku stock purchasePricePaise minimumStock")
          .sort({ name: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Product.countDocuments(filter),
      ]);
      const items = products.map((product) => ({
        ...product,
        inventoryValuePaise: product.stock * product.purchasePricePaise,
      }));
      return res.json({
        success: true,
        data: items,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    }

    const transactionFilter = {
      shop: req.shopId,
      status: "Completed",
      type: { $in: ["Cash Sale", "Sales Return"] },
    };
    if (req.query.from || req.query.to) {
      transactionFilter.transactionDate = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Invalid from date." });
        transactionFilter.transactionDate.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ success: false, message: "Invalid to date." });
        to.setHours(23, 59, 59, 999);
        transactionFilter.transactionDate.$lte = to;
      }
    }
    const transactions = await Transaction.find(transactionFilter).select("_id type items").lean();
    const saleTransactions = transactions.filter((transaction) => transaction.type === "Cash Sale");
    const invoices = await Invoice.find({
      shop: req.shopId,
      transaction: { $in: saleTransactions.map((transaction) => transaction._id) },
    }).select("items").populate("items.product", "name").lean();
    const products = new Map();
    for (const invoice of invoices) {
      for (const item of invoice.items) {
        const key = String(item.product?._id || item.product);
        const product = products.get(key) || {
          productId: key,
          name: item.name || item.product?.name || "Item",
          quantitySold: 0,
          salesPaise: 0,
        };
        product.quantitySold += item.quantity;
        product.salesPaise += item.lineTotalPaise;
        products.set(key, product);
      }
    }
    for (const transaction of transactions.filter((item) => item.type === "Sales Return")) {
      for (const item of transaction.items) {
        const key = String(item.product);
        const product = products.get(key) || {
          productId: key,
          name: item.name || "Item",
          quantitySold: 0,
          salesPaise: 0,
        };
        product.quantitySold -= item.quantity;
        product.salesPaise -= item.lineTotalPaise;
        products.set(key, product);
      }
    }
    const allItems = [...products.values()].sort((a, b) =>
      b.quantitySold - a.quantitySold || b.salesPaise - a.salesPaise,
    );
    const total = allItems.length;
    return res.json({
      success: true,
      data: allItems.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/summary", async (req, res, next) => {
  try {
    const filter = { shop: req.shopId, status: "Completed" };
    if (req.query.from || req.query.to) {
      filter.transactionDate = {};
      if (req.query.from) filter.transactionDate.$gte = new Date(req.query.from);
      if (req.query.to) {
        const to = new Date(req.query.to);
        to.setHours(23, 59, 59, 999);
        filter.transactionDate.$lte = to;
      }
    }

    const [transactions, customers, suppliers, products, movements] = await Promise.all([
      Transaction.find(filter).lean(),
      Customer.aggregate([{ $match: { shop: req.shopId, active: true } }, { $group: { _id: null, totalPaise: { $sum: "$outstandingPaise" }, count: { $sum: 1 } } }]),
      Supplier.aggregate([{ $match: { shop: req.shopId, active: true } }, { $group: { _id: null, totalPaise: { $sum: "$outstandingPaise" }, count: { $sum: 1 } } }]),
      Product.find({ shop: req.shopId, active: true }).lean(),
      StockMovement.find({ shop: req.shopId, type: { $in: ["Sale", "Sales Return"] } }).populate("transaction", "status transactionDate").lean(),
    ]);
    const reversedIds = transactions
      .filter((transaction) => transaction.type === "Reversal" && transaction.reversalOf)
      .map((transaction) => transaction.reversalOf);
    const reversedOriginals = reversedIds.length
      ? await Transaction.find({ shop: req.shopId, _id: { $in: reversedIds } })
        .select("_id type amountPaise amountPaidPaise")
        .lean()
      : [];
    const reversedOriginalById = new Map(reversedOriginals.map((transaction) => [
      String(transaction._id),
      transaction,
    ]));

    const saleTransactionIds = transactions
      .filter((transaction) => transaction.type === "Cash Sale")
      .map((transaction) => transaction._id);
    const invoices = await Invoice.find({
      shop: req.shopId,
      transaction: { $in: saleTransactionIds },
    }).select("gstPaise returnedGstPaise").lean();

    const summary = transactions.reduce((totals, transaction) => {
      if (transaction.type === "Cash Sale") {
        totals.salesPaise += transaction.amountPaise;
        totals.receivedPaise += transaction.amountPaidPaise || 0;
        totals.salesCount += 1;
      }
      if (transaction.type === "Sales Return") {
        totals.salesPaise -= transaction.amountPaise;
        totals.receivedPaise -= transaction.amountPaidPaise || 0;
      }
      if (transaction.type === "Credit Given") totals.ledgerCreditPaise += transaction.amountPaise;
      if (transaction.type === "Payment Received") totals.receivedPaise += transaction.amountPaise;
      if (transaction.type === "Expense") totals.expensesPaise += transaction.amountPaise;
      if (transaction.type === "Purchase") {
        totals.purchasesPaise += transaction.amountPaise;
        totals.paidToSuppliersPaise += transaction.amountPaidPaise || 0;
        totals.gstPaidPaise += transaction.gstPaise || 0;
      }
      if (transaction.type === "Purchase Return") {
        totals.purchasesPaise -= transaction.amountPaise;
        totals.paidToSuppliersPaise -= transaction.amountPaidPaise || 0;
        totals.gstPaidPaise -= transaction.gstPaise || 0;
      }
      if (transaction.type === "Supplier Payment") totals.paidToSuppliersPaise += transaction.amountPaise;
      if (transaction.type === "Reversal") {
        const reversed = reversedOriginalById.get(String(transaction.reversalOf));
        if (reversed?.type === "Sales Return") totals.receivedPaise += reversed.amountPaidPaise || 0;
      }
      return totals;
    }, { salesPaise: 0, salesCount: 0, ledgerCreditPaise: 0, receivedPaise: 0, expensesPaise: 0, purchasesPaise: 0, paidToSuppliersPaise: 0, gstPaidPaise: 0 });

    const cogsPaise = movements.reduce((total, movement) => {
      if (!movement.transaction || movement.transaction.status !== "Completed") return total;
      if (filter.transactionDate) {
        const date = movement.transaction.transactionDate;
        if (filter.transactionDate.$gte && date < filter.transactionDate.$gte) return total;
        if (filter.transactionDate.$lte && date > filter.transactionDate.$lte) return total;
      }
      const movementCostPaise = Math.abs(movement.quantity) * (movement.unitCostPaise || 0);
      return total + (movement.type === "Sales Return" ? -movementCostPaise : movementCostPaise);
    }, 0);
    const salesReturnGstPaise = transactions
      .filter((transaction) => transaction.type === "Sales Return")
      .reduce((total, transaction) => total + (transaction.gstPaise || 0), 0);
    const gstCollectedPaise = invoices.reduce(
      (total, invoice) => total + (invoice.gstPaise || 0),
      0,
    ) - salesReturnGstPaise;

    return res.json({
      success: true,
      data: {
        ...summary,
        gstCollectedPaise,
        cogsPaise,
        grossProfitPaise: summary.salesPaise - gstCollectedPaise - cogsPaise,
        customerOutstandingPaise: customers[0]?.totalPaise || 0,
        customerCount: customers[0]?.count || 0,
        supplierOutstandingPaise: suppliers[0]?.totalPaise || 0,
        supplierCount: suppliers[0]?.count || 0,
        inventoryValuationPaise: products.reduce((sum, product) => sum + product.stock * product.purchasePricePaise, 0),
        lowStockProducts: products.filter((product) => product.stock <= product.minimumStock).map((product) => ({
          id: product._id,
          name: product.name,
          stock: product.stock,
          minimumStock: product.minimumStock,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
