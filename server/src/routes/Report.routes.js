import express from "express";
import { z } from "zod";
import Customer from "../models/Customer.js";
import Expense from "../models/Expense.js";
import Invoice from "../models/Invoice.js";
import JournalVoucher from "../models/JournalVoucher.js";
import Product from "../models/Product.js";
import Supplier from "../models/Supplier.js";
import StockMovement from "../models/StockMovement.js";
import Transaction from "../models/Transaction.js";
import { requireAuth, requireShop, requirePermission } from "../middlewares/auth.js";
import { getCurrentCashBalance } from "../services/cashBalanceService.js";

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
          .select("name unit stock purchasePricePaise minimumStock")
          .sort({ name: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Product.countDocuments(filter),
      ]);
      const items = products.map((product) => ({
        ...product,
        inventoryValuePaise: Math.round(product.stock * product.purchasePricePaise),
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
    }).select("items").populate("items.product", "name unit").lean();
    const products = new Map();
    for (const invoice of invoices) {
      for (const item of invoice.items) {
        const key = String(item.product?._id || item.product);
        const product = products.get(key) || {
          productId: key,
          name: item.name || item.product?.name || "Item",
          unit: item.unit || item.product?.unit || "piece",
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
          unit: item.unit || "piece",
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

router.get("/balance-sheet", async (req, res, next) => {
  try {
    const [cash, customers, suppliers, products] = await Promise.all([
      getCurrentCashBalance(req.shopId),
      Customer.find({ shop: req.shopId, active: true }).select("name outstandingPaise").sort({ name: 1 }).lean(),
      Supplier.find({ shop: req.shopId, active: true }).select("name outstandingPaise").sort({ name: 1 }).lean(),
      Product.find({ shop: req.shopId, active: true }).select("name unit stock purchasePricePaise").sort({ name: 1 }).lean(),
    ]);
    const receivablesPaise = customers.reduce((total, customer) => total + customer.outstandingPaise, 0);
    const payablesPaise = suppliers.reduce((total, supplier) => total + supplier.outstandingPaise, 0);
    const inventoryValuePaise = products.reduce(
      (total, product) => total + Math.round(product.stock * product.purchasePricePaise),
      0,
    );
    const cashPaise = cash.currentBalancePaise;
    const cashAssetPaise = Math.max(cashPaise, 0);
    const bankOverdraftPaise = Math.max(-cashPaise, 0);
    const totalAssetsPaise = cashAssetPaise + receivablesPaise + inventoryValuePaise;
    const totalLiabilitiesPaise = payablesPaise + bankOverdraftPaise;
    const ownerEquityPaise = totalAssetsPaise - totalLiabilitiesPaise;

    return res.json({
      success: true,
      data: {
        asOf: new Date().toISOString(),
        assets: [
          {
            key: "cash",
            label: "Cashbook balance",
            amountPaise: cashAssetPaise,
            detailType: "cash",
            description: "Opening investment plus completed cashbook receipts, less payments and expenses.",
          },
          {
            key: "receivables",
            label: "Customer receivables",
            amountPaise: receivablesPaise,
            detailType: "customer-outstanding",
            description: "Outstanding amounts customers owe the shop.",
          },
          {
            key: "inventory",
            label: "Inventory at cost",
            amountPaise: inventoryValuePaise,
            detailType: "inventory-valuation",
            description: "Current stock valued at its recorded purchase cost.",
          },
        ],
        liabilities: [
          {
            key: "payables",
            label: "Supplier payables",
            amountPaise: payablesPaise,
            detailType: "supplier-outstanding",
            description: "Outstanding amounts the shop owes suppliers.",
          },
          {
            key: "overdraft",
            label: "Cashbook deficit",
            amountPaise: bankOverdraftPaise,
            detailType: "cash",
            description: "Shown as a liability when recorded cash outflows exceed the starting balance and receipts.",
          },
        ],
        totalAssetsPaise,
        totalLiabilitiesPaise,
        ownerEquityPaise,
        totalLiabilitiesAndEquityPaise: totalLiabilitiesPaise + ownerEquityPaise,
        openingInvestmentPaise: cash.openingBalancePaise,
        cashbookBalancePaise: cashPaise,
        cashMovementPaise: cash.allTimeNetMovementPaise,
        equityNote: "Owner equity is the balancing amount from the assets and liabilities recorded here. Other loans, owner withdrawals, and unrecorded assets are not included.",
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/sales-by-day", async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
    const filter = {
      shop: req.shopId,
      status: "Completed",
      type: { $in: ["Cash Sale", "Sales Return", "Payment Received", "Business Receipt", "Reversal"] },
    };
    if (req.query.from || req.query.to) {
      filter.transactionDate = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Invalid from date." });
        filter.transactionDate.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ success: false, message: "Invalid to date." });
        to.setHours(23, 59, 59, 999);
        filter.transactionDate.$lte = to;
      }
    }

    const transactions = await Transaction.find(filter)
      .select("_id type amountPaise amountPaidPaise gstPaise reversalOf transactionDate")
      .lean();
    const saleIds = transactions
      .filter((transaction) => transaction.type === "Cash Sale")
      .map((transaction) => transaction._id);
    const [invoices, reversedOriginals] = await Promise.all([
      Invoice.find({ shop: req.shopId, transaction: { $in: saleIds } })
        .select("transaction gstPaise")
        .lean(),
      Transaction.find({
        shop: req.shopId,
        _id: { $in: transactions.filter((item) => item.type === "Reversal" && item.reversalOf).map((item) => item.reversalOf) },
      }).select("_id type amountPaidPaise").lean(),
    ]);
    const gstBySale = new Map(invoices.map((invoice) => [String(invoice.transaction), invoice.gstPaise || 0]));
    const originalsById = new Map(reversedOriginals.map((transaction) => [String(transaction._id), transaction]));
    const days = new Map();
    const getDay = (date) => {
      const key = date.toISOString().slice(0, 10);
      if (!days.has(key)) {
        days.set(key, { date: key, invoiceCount: 0, salesPaise: 0, gstCollectedPaise: 0, paymentsReceivedPaise: 0 });
      }
      return days.get(key);
    };

    for (const transaction of transactions) {
      const day = getDay(transaction.transactionDate);
      if (transaction.type === "Cash Sale") {
        day.invoiceCount += 1;
        day.salesPaise += transaction.amountPaise;
        day.gstCollectedPaise += gstBySale.get(String(transaction._id)) || 0;
        day.paymentsReceivedPaise += transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Sales Return") {
        day.salesPaise -= transaction.amountPaise;
        day.gstCollectedPaise -= transaction.gstPaise || 0;
        day.paymentsReceivedPaise -= transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Payment Received") {
        day.paymentsReceivedPaise += transaction.amountPaise;
      } else if (transaction.type === "Business Receipt") {
        day.paymentsReceivedPaise += transaction.amountPaise;
      } else if (transaction.type === "Reversal") {
        const original = originalsById.get(String(transaction.reversalOf));
        if (original?.type === "Sales Return") {
          day.paymentsReceivedPaise += original.amountPaidPaise || 0;
        }
      }
    }

    const rows = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
    const total = rows.length;
    return res.json({
      success: true,
      data: rows.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/activity", async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const filter = { shop: req.shopId, status: "Completed" };
    if (req.query.types) {
      const parsedTypes = z.array(z.enum([
        "Credit Given",
        "Payment Received",
        "Business Receipt",
        "Cash Sale",
        "Expense",
        "Purchase",
        "Supplier Payment",
        "Sales Return",
        "Purchase Return",
        "Reversal",
      ])).safeParse(String(req.query.types).split(","));
      if (!parsedTypes.success || !parsedTypes.data.length) {
        return res.status(400).json({ success: false, message: "Choose valid transaction types." });
      }
      filter.type = { $in: parsedTypes.data };
    }
    if (req.query.from || req.query.to) {
      filter.transactionDate = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Invalid from date." });
        filter.transactionDate.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ success: false, message: "Invalid to date." });
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to))) to.setHours(23, 59, 59, 999);
        filter.transactionDate.$lte = to;
      }
    }

    const [transactions, total] = await Promise.all([
      Transaction.find(filter)
        .populate("customer supplier", "name")
        .populate("businessOperation", "partyName title")
        .sort({ transactionDate: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Transaction.countDocuments(filter),
    ]);
    const transactionIds = transactions.map((transaction) => transaction._id);
    const [invoices, purchaseMovements, saleMovements, expenses] = await Promise.all([
      Invoice.find({ shop: req.shopId, transaction: { $in: transactionIds } })
        .select("transaction items subtotalPaise gstPaise totalPaise amountPaidPaise returnedPaise")
        .populate("items.product", "name unit")
        .lean(),
      StockMovement.find({
        shop: req.shopId,
        transaction: { $in: transactionIds },
        type: "Purchase",
      }).select("transaction product productName quantity returnedQuantity unitCostPaise").populate("product", "name unit").lean(),
      StockMovement.find({
        shop: req.shopId,
        transaction: { $in: transactionIds },
        type: { $in: ["Sale", "Sales Return"] },
      }).select("transaction type quantity unitCostPaise").lean(),
      Expense.find({ shop: req.shopId, transaction: { $in: transactionIds } })
        .select("transaction category")
        .lean(),
    ]);
    const invoicesByTransaction = new Map(invoices.map((invoice) => [String(invoice.transaction), invoice]));
    const purchaseItemsByTransaction = new Map();
    for (const movement of purchaseMovements) {
      const key = String(movement.transaction);
      const items = purchaseItemsByTransaction.get(key) || [];
      items.push({
        productId: String(movement.product?._id || movement.product),
        name: movement.productName || movement.product?.name || "Item",
        quantity: movement.quantity,
        unit: movement.product?.unit || "piece",
        returnableQuantity: movement.quantity - (movement.returnedQuantity || 0),
        returnedQuantity: movement.returnedQuantity || 0,
        unitPricePaise: movement.unitCostPaise || 0,
        gstPercent: 0,
        gstPaise: 0,
        lineTotalPaise: Math.round(movement.quantity * (movement.unitCostPaise || 0)),
      });
      purchaseItemsByTransaction.set(key, items);
    }
    const cogsByTransaction = new Map();
    for (const movement of saleMovements) {
      const key = String(movement.transaction);
      const costPaise = Math.round(Math.abs(movement.quantity) * (movement.unitCostPaise || 0));
      cogsByTransaction.set(key, (cogsByTransaction.get(key) || 0) +
        (movement.type === "Sales Return" ? -costPaise : costPaise));
    }
    const expenseCategoryByTransaction = new Map(expenses.map((expense) => [
      String(expense.transaction),
      expense.category,
    ]));

    const data = transactions.map((transaction) => {
      const key = String(transaction._id);
      const invoice = invoicesByTransaction.get(key);
      const purchaseItems = purchaseItemsByTransaction.get(key) || [];
      let items = transaction.items || [];
      if (transaction.type === "Cash Sale" && invoice) {
        items = invoice.items.map((item, lineIndex) => ({
          lineIndex,
          productId: String(item.product?._id || item.product),
          name: item.name || item.product?.name || "Item",
          quantity: item.quantity,
          unitPricePaise: item.unitPricePaise,
          gstPercent: item.gstPercent || 0,
          gstPaise: item.gstPaise || 0,
          lineTotalPaise: item.lineTotalPaise,
        }));
      } else if (transaction.type === "Purchase" && purchaseItems.length) {
        items = transaction.items?.length
          ? transaction.items.map((item) => {
            const movement = purchaseItems.find((entry) => entry.productId === String(item.product));
            return {
              productId: String(item.product),
              name: item.name || movement?.name || "Item",
              quantity: item.quantity,
              returnableQuantity: movement?.returnableQuantity ?? item.quantity,
              returnedQuantity: movement?.returnedQuantity || 0,
              unitPricePaise: item.unitPricePaise || 0,
              gstPercent: item.gstPercent || 0,
              gstPaise: item.gstPaise || 0,
              lineTotalPaise: item.lineTotalPaise || 0,
            };
          })
          : purchaseItems;
      }
      return {
        ...transaction,
        supplierName: transaction.supplierName || transaction.supplier?.name || "",
        expenseCategory: expenseCategoryByTransaction.get(key) || "",
        cogsPaise: cogsByTransaction.get(key) || 0,
        grossProfitPaise: transaction.type === "Cash Sale"
          ? transaction.amountPaise - (invoice?.gstPaise || 0) - (cogsByTransaction.get(key) || 0)
          : transaction.type === "Sales Return"
            ? -transaction.amountPaise + (transaction.gstPaise || 0) - (cogsByTransaction.get(key) || 0)
            : null,
        items: items.map((item) => ({
          ...item,
          productId: String(item.productId || item.product || ""),
          name: item.name || "Item",
        })),
        invoiceSummary: transaction.type === "Cash Sale" && invoice
          ? {
            subtotalPaise: invoice.subtotalPaise,
            gstPaise: invoice.gstPaise || 0,
            totalPaise: invoice.totalPaise,
            amountPaidPaise: invoice.amountPaidPaise || 0,
            balancePaise: Math.max(invoice.totalPaise - (invoice.returnedPaise || 0) - (invoice.amountPaidPaise || 0), 0),
          }
          : null,
      };
    });
    return res.json({
      success: true,
      data,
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
    const voucherFilter = { shop: req.shopId };
    if (filter.transactionDate) voucherFilter.voucherDate = { ...filter.transactionDate };

    const [transactions, customers, suppliers, products, movements, vouchers] = await Promise.all([
      Transaction.find(filter).lean(),
      Customer.aggregate([{ $match: { shop: req.shopId, active: true } }, { $group: { _id: null, totalPaise: { $sum: "$outstandingPaise" }, count: { $sum: 1 } } }]),
      Supplier.aggregate([{ $match: { shop: req.shopId, active: true } }, { $group: { _id: null, totalPaise: { $sum: "$outstandingPaise" }, count: { $sum: 1 } } }]),
      Product.find({ shop: req.shopId, active: true }).lean(),
      StockMovement.find({ shop: req.shopId, type: { $in: ["Sale", "Sales Return"] } }).populate("transaction", "status transactionDate").lean(),
      JournalVoucher.find(voucherFilter).select("voucherType amountPaise").lean(),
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
        totals.salesReturnsPaise += transaction.amountPaise;
        totals.salesReturnCount += 1;
        totals.receivedPaise -= transaction.amountPaidPaise || 0;
      }
      if (transaction.type === "Credit Given") totals.ledgerCreditPaise += transaction.amountPaise;
      if (transaction.type === "Payment Received") totals.receivedPaise += transaction.amountPaise;
      if (transaction.type === "Business Receipt") {
        totals.receivedPaise += transaction.amountPaise;
        totals.otherBusinessIncomePaise += transaction.amountPaise;
      }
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
    }, {
      salesPaise: 0,
      salesCount: 0,
      salesReturnsPaise: 0,
      salesReturnCount: 0,
      ledgerCreditPaise: 0,
      receivedPaise: 0,
      otherBusinessIncomePaise: 0,
      expensesPaise: 0,
      purchasesPaise: 0,
      paidToSuppliersPaise: 0,
      gstPaidPaise: 0,
    });

    const cogsPaise = movements.reduce((total, movement) => {
      if (!movement.transaction || movement.transaction.status !== "Completed") return total;
      if (filter.transactionDate) {
        const date = movement.transaction.transactionDate;
        if (filter.transactionDate.$gte && date < filter.transactionDate.$gte) return total;
        if (filter.transactionDate.$lte && date > filter.transactionDate.$lte) return total;
      }
      const movementCostPaise = Math.round(Math.abs(movement.quantity) * (movement.unitCostPaise || 0));
      return total + (movement.type === "Sales Return" ? -movementCostPaise : movementCostPaise);
    }, 0);
    const salesReturnGstPaise = transactions
      .filter((transaction) => transaction.type === "Sales Return")
      .reduce((total, transaction) => total + (transaction.gstPaise || 0), 0);
    const gstCollectedPaise = invoices.reduce(
      (total, invoice) => total + (invoice.gstPaise || 0),
      0,
    ) - salesReturnGstPaise;
    const saleVouchersPaise = vouchers
      .filter((voucher) => voucher.voucherType === "Sale")
      .reduce((total, voucher) => total + voucher.amountPaise, 0);
    const purchaseVouchersPaise = vouchers
      .filter((voucher) => voucher.voucherType === "Purchase")
      .reduce((total, voucher) => total + voucher.amountPaise, 0);
    const grossProfitPaise = summary.salesPaise - gstCollectedPaise - cogsPaise;
    const netSalesExcludingGstPaise = summary.salesPaise - gstCollectedPaise;

    return res.json({
      success: true,
      data: {
        ...summary,
        saleVouchersPaise,
        purchaseVouchersPaise,
        gstCollectedPaise,
        cogsPaise,
        grossProfitPaise,
        netSalesExcludingGstPaise,
        grossMarginBps: netSalesExcludingGstPaise > 0
          ? Math.round((grossProfitPaise * 10000) / netSalesExcludingGstPaise)
          : 0,
        netProfitPaise: grossProfitPaise + saleVouchersPaise + summary.otherBusinessIncomePaise - summary.expensesPaise - purchaseVouchersPaise,
        customerOutstandingPaise: customers[0]?.totalPaise || 0,
        customerCount: customers[0]?.count || 0,
        supplierOutstandingPaise: suppliers[0]?.totalPaise || 0,
        supplierCount: suppliers[0]?.count || 0,
        inventoryValuationPaise: products.reduce((sum, product) => sum + Math.round(product.stock * product.purchasePricePaise), 0),
        lowStockProducts: products.filter((product) => product.stock <= product.minimumStock).map((product) => ({
          id: product._id,
          name: product.name,
          unit: product.unit || "piece",
          stock: product.stock,
          minimumStock: product.minimumStock,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/voucher-activity", async (req, res, next) => {
  const parsedType = z.enum(["Sale", "Purchase"]).safeParse(req.query.type);
  if (!parsedType.success) {
    return res.status(400).json({ success: false, message: "Choose Sale or Purchase vouchers." });
  }
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const filter = { shop: req.shopId, voucherType: parsedType.data };
    if (req.query.from || req.query.to) {
      filter.voucherDate = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ success: false, message: "Invalid from date." });
        filter.voucherDate.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ success: false, message: "Invalid to date." });
        to.setHours(23, 59, 59, 999);
        filter.voucherDate.$lte = to;
      }
    }
    const [data, total] = await Promise.all([
      JournalVoucher.find(filter)
        .sort({ voucherDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      JournalVoucher.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
