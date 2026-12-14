import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import app from "../src/app.js";
import AuditLog from "../src/models/AuditLog.js";
import BusinessOperation from "../src/models/BusinessOperation.js";
import Customer from "../src/models/Customer.js";
import Expense from "../src/models/Expense.js";
import Invoice from "../src/models/Invoice.js";
import JournalVoucher from "../src/models/JournalVoucher.js";
import Payment from "../src/models/Payment.js";
import Product from "../src/models/Product.js";
import Shop from "../src/models/Shop.js";
import Staff from "../src/models/Staff.js";
import SuperAdminAuditLog from "../src/models/SuperAdminAuditLog.js";
import StockMovement from "../src/models/StockMovement.js";
import Supplier from "../src/models/Supplier.js";
import Transaction from "../src/models/Transaction.js";
import User from "../src/models/User.js";
import { createCredit } from "../src/services/ledgerService.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { ensureTransactionIndexes } from "../src/utils/ensureTransactionIndexes.js";
import { ensureVoucherIndexes } from "../src/utils/ensureVoucherIndexes.js";

const created = { shops: [], users: [] };
let server;
let baseUrl;
let ownerA;
let ownerB;
let shopA;
let shopB;
let customerA;
let customerB;
let supplierA;
let productA;
let productB;
let tokenA;
let tokenB;
let staffToken;

const permissions = {
  customers: true,
  transactions: true,
  inventory: true,
  reports: true,
  settings: true,
};
const randomPhone = () => String(Math.floor(1000000000 + Math.random() * 9000000000));

async function createOwner(label) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await User.create({
    name: `${label} Owner`,
    businessName: `${label} Test Shop`,
    email: `${label.toLowerCase()}-${suffix}@example.test`,
    password: "test-password-hash",
    role: "retailer",
    phone: randomPhone(),
  });
  created.users.push(user._id);
  const shop = await Shop.create({
    name: `${label} Test Shop`,
    owner: user._id,
    businessType: "retailer",
  });
  created.shops.push(shop._id);
  await Staff.create({ shop: shop._id, user: user._id, role: "Owner", permissions });
  return { user, shop, token: signAccessToken(user, shop.id) };
}

async function request(path, token, body, method, extraHeaders = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error("Set MONGODB_URI to a transaction-capable MongoDB test database before running integration tests.");
  }
  await mongoose.connect(process.env.MONGODB_URI);
  await ensureTransactionIndexes();
  await ensureVoucherIndexes();
  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ownerOne = await createOwner("One");
  const ownerTwo = await createOwner("Two");
  ownerA = ownerOne.user;
  ownerB = ownerTwo.user;
  shopA = ownerOne.shop;
  shopB = ownerTwo.shop;
  tokenA = ownerOne.token;
  tokenB = ownerTwo.token;

  customerA = await Customer.create({ shop: shopA._id, name: "Customer One", phone: randomPhone() });
  customerB = await Customer.create({ shop: shopB._id, name: "Customer Two", phone: randomPhone() });
  await Customer.updateMany(
    { _id: { $in: [customerA._id, customerB._id] } },
    { $unset: { accountType: "" } },
  );
  supplierA = await Supplier.create({
    shop: shopA._id,
    name: "Supplier One",
    outstandingPaise: 30000,
  });
  productA = await Product.create({
    shop: shopA._id,
    name: "Product One",
    sku: "ONE-1",
    purchasePricePaise: 10000,
    sellingPricePaise: 25000,
    stock: 5,
    minimumStock: 1,
  });
  productB = await Product.create({
    shop: shopB._id,
    name: "Product Two",
    sku: "TWO-1",
    purchasePricePaise: 10000,
    sellingPricePaise: 25000,
    stock: 5,
    minimumStock: 1,
  });

  const staff = await User.create({
    name: "Limited Staff",
    businessName: shopA.name,
    email: `staff-${Date.now()}@example.test`,
    password: "test-password-hash",
    role: "retailer",
    phone: randomPhone(),
  });
  created.users.push(staff._id);
  await Staff.create({
    shop: shopA._id,
    user: staff._id,
    role: "Staff",
    permissions: { ...permissions, customers: false, inventory: false },
  });
  staffToken = signAccessToken(staff, shopA.id);
});

after(async () => {
  if (mongoose.connection.readyState === 1 && created.shops.length) {
    const shopFilter = { shop: { $in: created.shops } };
    await Promise.all([
      Staff.deleteMany(shopFilter),
      BusinessOperation.deleteMany(shopFilter),
      Customer.deleteMany(shopFilter),
      Supplier.deleteMany(shopFilter),
      Product.deleteMany(shopFilter),
      Transaction.deleteMany(shopFilter),
      Invoice.deleteMany(shopFilter),
      Payment.deleteMany(shopFilter),
      SuperAdminAuditLog.deleteMany({ companyId: { $in: created.shops } }),
      Expense.deleteMany(shopFilter),
      JournalVoucher.deleteMany(shopFilter),
      StockMovement.deleteMany(shopFilter),
      AuditLog.deleteMany(shopFilter),
    ]);
    await Shop.deleteMany({ _id: { $in: created.shops } });
  }
  if (mongoose.connection.readyState === 1 && created.users.length) {
    await User.deleteMany({ _id: { $in: created.users } });
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

test("reversals, idempotency, tenant scoping, references, and staff permissions", async (t) => {
  await t.test("enforces shop scoping and configured module permissions", async () => {
    const customersForA = await request("/api/customers", tokenA);
    assert.equal(customersForA.status, 200);
    assert.deepEqual(customersForA.body.data.map((item) => String(item._id)), [String(customerA._id)]);
    assert.equal(customersForA.body.data[0].accountType, "Debtor");
    const customersForB = await request("/api/customers", tokenB);
    assert.deepEqual(customersForB.body.data.map((item) => String(item._id)), [String(customerB._id)]);
    assert.equal(customersForB.body.data[0].accountType, "Debtor");

    const crossShopEdit = await request(`/api/customers/${customerB._id}`, tokenA, { name: "Changed" }, "PATCH");
    assert.equal(crossShopEdit.status, 404);
    const crossShopCredit = await request("/api/transactions/credit", tokenA, {
      customerId: String(customerB._id),
      amountPaise: 1000,
    });
    assert.equal(crossShopCredit.status, 404);
    const productsForA = await request("/api/products", tokenA);
    assert.equal(productsForA.status, 200);
    assert.deepEqual(productsForA.body.data.map((item) => String(item._id)), [String(productA._id)]);

    const disabledPermissions = {
      customers: false,
      transactions: false,
      inventory: false,
      reports: false,
      settings: false,
    };
    const limitedStaff = await Staff.findOne({ shop: shopA._id, role: "Staff" });
    await Staff.updateOne({ _id: limitedStaff._id }, {
      $set: { permissions: disabledPermissions },
    });
    let disabledModuleResponses;
    try {
      disabledModuleResponses = await Promise.all([
        request("/api/customers", staffToken),
        request("/api/transactions", staffToken),
        request("/api/products", staffToken),
        request("/api/reports/summary", staffToken),
        request("/api/plans", staffToken),
      ]);
    } finally {
      await Staff.updateOne({ _id: limitedStaff._id }, {
        $set: { permissions: { ...permissions, customers: false, inventory: false } },
      });
    }
    assert.deepEqual(disabledModuleResponses.map((response) => response.status), [403, 403, 403, 403, 403]);

    assert.equal((await request("/api/customers", staffToken)).status, 403);
    assert.equal((await request("/api/products", staffToken)).status, 403);
    assert.equal((await request("/api/transactions", staffToken)).status, 200);
    assert.equal((await request("/api/plans", staffToken)).status, 403);
    await Staff.updateOne({ shop: shopA._id, user: ownerA._id }, { $set: { "permissions.settings": false } });
    let plansWithoutSettings;
    try {
      plansWithoutSettings = await request("/api/plans", tokenA);
    } finally {
      await Staff.updateOne({ shop: shopA._id, user: ownerA._id }, { $set: { "permissions.settings": true } });
    }
    assert.equal(plansWithoutSettings.status, 403);
    assert.equal((await request("/api/shops", staffToken, {
      name: "Unauthorized Staff Shop",
      businessType: "retailer",
    })).status, 403);

    const sharedKey = `shared-shop-key-${Date.now()}`;
    const [localTransaction, foreignTransaction] = await Promise.all([
      createCredit({
        shopId: shopA._id,
        actorId: ownerA._id,
        customerId: customerA._id,
        amountPaise: 2000,
        idempotencyKey: sharedKey,
      }),
      createCredit({
        shopId: shopB._id,
        actorId: ownerB._id,
        customerId: customerB._id,
        amountPaise: 1000,
        idempotencyKey: sharedKey,
      }),
    ]);
    assert.notEqual(String(localTransaction._id), String(foreignTransaction._id));
    assert.notEqual(localTransaction.reference, foreignTransaction.reference);
    assert.equal(await Transaction.countDocuments({ idempotencyKey: sharedKey }), 2);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    const crossShopReverse = await request(
      `/api/transactions/${foreignTransaction._id}/reverse`,
      tokenA,
      {},
    );
    assert.equal(crossShopReverse.status, 404);
    assert.equal((await Customer.findById(customerB._id)).outstandingPaise, 1000);
    const localReverse = await request(`/api/transactions/${localTransaction._id}/reverse`, tokenA, {});
    assert.equal(localReverse.status, 201);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
  });

  await t.test("deduplicates concurrent retries and safely reverses dependent entries", async () => {
    const key = `integration-credit-${Date.now()}`;
    const payload = { customerId: String(customerA._id), amountPaise: 50000 };
    const [first, retry] = await Promise.all([
      request("/api/transactions/credit", tokenA, payload, "POST", { "Idempotency-Key": key }),
      request("/api/transactions/credit", tokenA, payload, "POST", { "Idempotency-Key": key }),
    ]);
    assert.equal(first.status, 201);
    assert.equal(retry.status, 201);
    assert.equal(first.body.data._id, retry.body.data._id);
    assert.equal(await Transaction.countDocuments({ shop: shopA._id, idempotencyKey: key }), 1);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 50000);

    const creditId = first.body.data._id;
    const changedDate = "2024-06-15T00:00:00.000Z";
    const metadataEdit = await request(`/api/transactions/${creditId}`, tokenA, {
      transactionDate: changedDate,
      description: "Corrected transaction note",
      amountPaise: 1,
    }, "PATCH");
    assert.equal(metadataEdit.status, 200);
    assert.equal(metadataEdit.body.data.amountPaise, 50000);
    assert.equal(metadataEdit.body.data.description, "Corrected transaction note");
    assert.equal(new Date(metadataEdit.body.data.transactionDate).toISOString(), changedDate);
    assert.equal(await AuditLog.countDocuments({
      shop: shopA._id,
      entityId: new mongoose.Types.ObjectId(creditId),
      action: "TRANSACTION_METADATA_UPDATED",
    }), 1);

    const payment = await request("/api/transactions/payment", tokenA, {
      customerId: String(customerA._id),
      amountPaise: 20000,
      paymentMethod: "Cash",
    });
    assert.equal(payment.status, 201);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 30000);

    const blockedCreditReverse = await request(`/api/transactions/${creditId}/reverse`, tokenA, {});
    assert.equal(blockedCreditReverse.status, 422);

    const paymentReverse = await request(`/api/transactions/${payment.body.data._id}/reverse`, tokenA, {});
    assert.equal(paymentReverse.status, 201);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 50000);

    const creditReverse = await request(`/api/transactions/${creditId}/reverse`, tokenA, {});
    assert.equal(creditReverse.status, 201);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
    assert.equal((await request(`/api/transactions/${creditId}/reverse`, tokenA, {})).status, 409);

    const foreignShopCredit = await createCredit({
      shopId: shopB._id,
      actorId: ownerB._id,
      customerId: customerB._id,
      amountPaise: 1000,
      idempotencyKey: `second-shop-${Date.now()}`,
    });
    const references = await Transaction.find({
      _id: { $in: [creditId, foreignShopCredit._id] },
    }).select("reference").lean();
    assert.equal(new Set(references.map((entry) => entry.reference)).size, 2);
  });

  await t.test("reverses sale stock, invoice, and payment records atomically", async () => {
    const untrackedCreditSale = await request("/api/transactions/sale", tokenA, {
      amountPaidPaise: 0,
      paymentMethod: "Credit",
      items: [{ productId: String(productA._id), quantity: 1 }],
    });
    assert.equal(untrackedCreditSale.status, 422);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    const invalidTaxSale = await request("/api/transactions/sale", tokenA, {
      amountPaidPaise: 10000,
      items: [{ productId: String(productA._id), quantity: 1, gstPercent: 100.01 }],
    });
    assert.equal(invalidTaxSale.status, 400);
    assert.equal((await Product.findById(productA._id)).stock, 5);

    const sale = await request("/api/transactions/sale", tokenA, {
      customerId: String(customerA._id),
      amountPaidPaise: 10000,
      paymentMethod: "Cash",
      items: [
        { productId: String(productA._id), quantity: 1, unitPricePaise: 30000, gstPercent: 18 },
        { productId: String(productA._id), quantity: 2, unitPricePaise: 10000, gstPercent: 5 },
        { productId: String(productA._id), quantity: 1, unitPricePaise: 101, gstPercent: 5 },
      ],
    });
    assert.equal(sale.status, 201);
    assert.equal(sale.body.data.amountPaise, 56506);
    assert.equal((await Product.findById(productA._id)).stock, 1);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 46506);
    const invoice = await Invoice.findOne({ shop: shopA._id, transaction: sale.body.data._id });
    assert.equal(invoice.subtotalPaise, 50101);
    assert.equal(invoice.gstPaise, 6405);
    assert.equal(invoice.totalPaise, 56506);
    assert.deepEqual(invoice.items.map((item) => item.name), ["Product One", "Product One", "Product One"]);
    assert.deepEqual(invoice.items.map((item) => item.unitPricePaise), [30000, 10000, 101]);
    assert.deepEqual(invoice.items.map((item) => item.gstPercent), [18, 5, 5]);
    assert.deepEqual(invoice.items.map((item) => item.gstPaise), [5400, 1000, 5]);
    assert.deepEqual(invoice.items.map((item) => item.quantity), [1, 2, 1]);
    assert.deepEqual(invoice.items.map((item) => item.lineTotalPaise), [35400, 21000, 106]);
    const transactionList = await request("/api/transactions", tokenA);
    const saleRow = transactionList.body.data.find((item) => item._id === sale.body.data._id);
    assert.deepEqual(saleRow.items.map((item) => [item.name, item.quantity]), [
      ["Product One", 1],
      ["Product One", 2],
      ["Product One", 1],
    ]);
    assert.deepEqual([
      saleRow.invoiceSummary.subtotalPaise,
      saleRow.invoiceSummary.gstPaise,
      saleRow.invoiceSummary.totalPaise,
      saleRow.invoiceSummary.amountPaidPaise,
      saleRow.invoiceSummary.balancePaise,
    ], [50101, 6405, 56506, 10000, 46506]);

    const report = await request("/api/reports/summary", tokenA);
    assert.equal(report.status, 200);
    assert.equal(report.body.data.salesPaise, 56506);
    assert.equal(report.body.data.salesCount, 1);
    assert.equal(report.body.data.gstCollectedPaise, 6405);
    assert.equal(report.body.data.netSalesExcludingGstPaise, 50101);
    assert.equal(report.body.data.grossProfitPaise, 10101);
    assert.equal(report.body.data.grossMarginBps, 2016);
    const saleDate = sale.body.data.transactionDate.slice(0, 10);
    const salesByDay = await request(`/api/reports/sales-by-day?from=${saleDate}&to=${saleDate}`, tokenA);
    assert.equal(salesByDay.status, 200);
    assert.deepEqual(salesByDay.body.data.map((item) => [
      item.date,
      item.invoiceCount,
      item.salesPaise,
      item.gstCollectedPaise,
    ]), [[saleDate, 1, 56506, 6405]]);
    const reportActivity = await request(`/api/reports/activity?from=${saleDate}&to=${saleDate}`, tokenA);
    assert.equal(reportActivity.status, 200);
    const detailedSale = reportActivity.body.data.find((item) => item._id === sale.body.data._id);
    assert.deepEqual([
      detailedSale.invoiceSummary.subtotalPaise,
      detailedSale.invoiceSummary.gstPaise,
      detailedSale.invoiceSummary.totalPaise,
      detailedSale.invoiceSummary.amountPaidPaise,
      detailedSale.invoiceSummary.balancePaise,
    ], [50101, 6405, 56506, 10000, 46506]);
    const filteredActivity = await request(`/api/reports/activity?from=${saleDate}&to=${saleDate}&types=Cash%20Sale`, tokenA);
    assert.equal(filteredActivity.status, 200);
    assert.deepEqual(filteredActivity.body.data.map((item) => item.type), ["Cash Sale"]);
    assert.equal(filteredActivity.body.data[0].cogsPaise, 40000);
    assert.equal(filteredActivity.body.data[0].grossProfitPaise, 10101);
    assert.equal((await request(`/api/reports/activity?types=Not%20A%20Type`, tokenA)).status, 400);
    assert.equal((await request("/api/reports/sales-by-day?from=invalid", tokenA)).status, 400);
    const productPerformance = await request("/api/reports/details?type=product-performance", tokenA);
    assert.equal(productPerformance.status, 200);
    assert.deepEqual(productPerformance.body.data.map((item) => [
      item.name,
      item.quantitySold,
      item.salesPaise,
    ]), [["Product One", 4, 56506]]);
    assert.deepEqual((await request("/api/reports/details?type=product-performance&from=2001-01-01&to=2001-01-31", tokenA)).body.data, []);
    const customerOutstanding = await request("/api/reports/details?type=customer-outstanding", tokenA);
    assert.equal(customerOutstanding.body.data[0].name, "Customer One");
    assert.equal(customerOutstanding.body.data[0].outstandingPaise, 46506);
    const inventoryValuation = await request("/api/reports/details?type=inventory-valuation", tokenA);
    assert.equal(inventoryValuation.body.data[0].inventoryValuePaise, 10000);
    assert.equal((await request("/api/reports/details?type=product-performance&from=invalid", tokenA)).status, 400);

    const invoiceDate = "2025-03-08T00:00:00.000Z";
    const edit = await request(`/api/transactions/${sale.body.data._id}`, tokenA, {
      transactionDate: invoiceDate,
      description: "Updated bill note",
    }, "PATCH");
    assert.equal(edit.status, 200);
    const updatedInvoice = await Invoice.findOne({ shop: shopA._id, transaction: sale.body.data._id });
    assert.equal(updatedInvoice.invoiceDate.toISOString(), invoiceDate);

    const reversal = await request(`/api/transactions/${sale.body.data._id}/reverse`, tokenA, {});
    assert.equal(reversal.status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
    assert.equal(await Payment.countDocuments({ shop: shopA._id, transaction: sale.body.data._id, status: "Reversed" }), 1);
    assert.equal(await Invoice.countDocuments({ shop: shopA._id, transaction: sale.body.data._id, status: "Reversed" }), 1);
    const reversedSaleReport = await request("/api/reports/summary", tokenA);
    assert.equal(reversedSaleReport.body.data.salesPaise, 0);
    assert.equal(reversedSaleReport.body.data.gstCollectedPaise, 0);
    assert.equal(reversedSaleReport.body.data.grossProfitPaise, 0);
    assert.deepEqual((await request("/api/reports/details?type=product-performance", tokenA)).body.data, []);
  });

  await t.test("allocates customer receipts to invoices and reverses allocations safely", async () => {
    const firstSale = await request("/api/transactions/sale", tokenA, {
      customerId: String(customerA._id),
      amountPaidPaise: 0,
      paymentMethod: "Credit",
      items: [{ productId: String(productA._id), quantity: 1, unitPricePaise: 10000 }],
    });
    const secondSale = await request("/api/transactions/sale", tokenA, {
      customerId: String(customerA._id),
      amountPaidPaise: 0,
      paymentMethod: "Credit",
      items: [{ productId: String(productA._id), quantity: 1, unitPricePaise: 20000 }],
    });
    const firstInvoice = await Invoice.findOne({ shop: shopA._id, transaction: firstSale.body.data._id });
    const secondInvoice = await Invoice.findOne({ shop: shopA._id, transaction: secondSale.body.data._id });
    const openInvoices = await request(`/api/invoices?customerId=${customerA._id}&outstanding=true`, tokenA);
    assert.deepEqual(new Set(openInvoices.body.data.map((invoice) => String(invoice._id))), new Set([
      String(firstInvoice._id),
      String(secondInvoice._id),
    ]));

    const excessiveAllocation = await request("/api/transactions/payment", tokenA, {
      customerId: String(customerA._id),
      amountPaise: 5000,
      allocations: [{ invoiceId: String(firstInvoice._id), amountPaise: 6000 }],
    });
    assert.equal(excessiveAllocation.status, 422);

    const targetedPayment = await request("/api/transactions/payment", tokenA, {
      customerId: String(customerA._id),
      amountPaise: 15000,
      paymentMethod: "UPI",
      allocations: [
        { invoiceId: String(firstInvoice._id), amountPaise: 3000 },
        { invoiceId: String(secondInvoice._id), amountPaise: 12000 },
      ],
    });
    assert.equal(targetedPayment.status, 201);
    const storedPayment = await Payment.findOne({ shop: shopA._id, transaction: targetedPayment.body.data._id });
    assert.equal(storedPayment.allocations.length, 2);
    assert.equal((await Invoice.findById(firstInvoice._id)).amountPaidPaise, 3000);
    assert.equal((await Invoice.findById(secondInvoice._id)).amountPaidPaise, 12000);
    const targetedReversal = await request(`/api/transactions/${targetedPayment.body.data._id}/reverse`, tokenA, {});
    assert.equal(targetedReversal.status, 201);
    assert.equal((await Invoice.findById(firstInvoice._id)).amountPaidPaise, 0);
    assert.equal((await Invoice.findById(secondInvoice._id)).amountPaidPaise, 0);

    const oldestFirstPayment = await request("/api/transactions/payment", tokenA, {
      customerId: String(customerA._id),
      amountPaise: 15000,
      paymentMethod: "Cash",
    });
    assert.equal(oldestFirstPayment.status, 201);
    const automaticAllocation = await Payment.findOne({ shop: shopA._id, transaction: oldestFirstPayment.body.data._id });
    assert.deepEqual(automaticAllocation.allocations.map((allocation) => allocation.amountPaise), [10000, 5000]);
    assert.equal((await Invoice.findById(firstInvoice._id)).status, "Paid");
    assert.equal((await Invoice.findById(secondInvoice._id)).status, "Partial");
    assert.equal((await request(`/api/transactions/${oldestFirstPayment.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Invoice.findById(firstInvoice._id)).status, "Unpaid");
    assert.equal((await Invoice.findById(secondInvoice._id)).status, "Unpaid");
    assert.equal((await request(`/api/transactions/${secondSale.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await request(`/api/transactions/${firstSale.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
  });

  await t.test("records supplier payments in the transaction ledger and restores them on reversal", async () => {
    const payment = await request("/api/transactions/supplier-payment", tokenA, {
      supplierId: String(supplierA._id),
      amountPaise: 10000,
      paymentMethod: "UPI",
      description: "Supplier settlement",
    });
    assert.equal(payment.status, 201);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 20000);
    assert.equal(await Payment.countDocuments({
      shop: shopA._id,
      transaction: payment.body.data._id,
      partyType: "Supplier",
      status: "Completed",
    }), 1);

    const transactions = await request("/api/transactions", tokenA);
    const ledgerPayment = transactions.body.data.find((item) => item._id === payment.body.data._id);
    assert.equal(ledgerPayment.supplier.name, "Supplier One");

    const reversed = await request(`/api/transactions/${payment.body.data._id}/reverse`, tokenA, {});
    assert.equal(reversed.status, 201);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 30000);
  });

  await t.test("records supplier bills as purchases and increases inventory", async () => {
    const purchase = await request("/api/transactions/purchase", tokenA, {
      supplierId: String(supplierA._id),
      amountPaidPaise: 5000,
      paymentMethod: "Cash",
      items: [{ productId: String(productA._id), quantity: 2, gstPercent: 18 }],
    });
    assert.equal(purchase.status, 201);
    assert.equal(purchase.body.data.amountPaise, 23600);
    assert.equal(purchase.body.data.amountPaidPaise, 5000);
    assert.equal(purchase.body.data.gstPaise, 3600);
    assert.equal((await Product.findById(productA._id)).stock, 7);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 48600);
    const transactionList = await request("/api/transactions", tokenA);
    const purchaseRow = transactionList.body.data.find((item) => item._id === purchase.body.data._id);
    assert.deepEqual(purchaseRow.items.map((item) => [item.name, item.quantity]), [["Product One", 2]]);

    const editedPurchase = await request(`/api/transactions/${purchase.body.data._id}`, tokenA, {
      transactionDate: purchase.body.data.transactionDate,
      description: "Updated supplier purchase",
      items: [{
        productId: String(productA._id),
        quantity: 3,
        unitPricePaise: 12000,
        gstPercent: 5,
      }],
    }, "PATCH");
    assert.equal(editedPurchase.status, 200);
    assert.equal(editedPurchase.body.data.amountPaise, 37800);
    assert.equal(editedPurchase.body.data.gstPaise, 1800);
    assert.equal((await Product.findById(productA._id)).stock, 8);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 62800);

    const reversed = await request(`/api/transactions/${purchase.body.data._id}/reverse`, tokenA, {});
    assert.equal(reversed.status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 30000);

    const sale = await request("/api/transactions/sale", tokenA, {
      customerId: String(customerA._id),
      amountPaidPaise: 0,
      paymentMethod: "Credit",
      items: [{ productId: String(productA._id), quantity: 1 }],
    });
    const editedSale = await request(`/api/transactions/${sale.body.data._id}`, tokenA, {
      transactionDate: sale.body.data.transactionDate,
      description: "Updated customer bill",
      items: [{
        productId: String(productA._id),
        quantity: 2,
        unitPricePaise: 20000,
        gstPercent: 5,
      }],
    }, "PATCH");
    assert.equal(editedSale.status, 200);
    assert.equal(editedSale.body.data.amountPaise, 42000);
    assert.equal(editedSale.body.data.gstPaise, 2000);
    assert.equal((await Product.findById(productA._id)).stock, 3);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 42000);
    assert.equal((await request(`/api/transactions/${sale.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
  });

  await t.test("edits products and suppliers and records stock adjustments", async () => {
    const updatedProduct = await request(`/api/products/${productA._id}`, tokenA, {
      name: "Product One Updated",
      sku: "ONE-1",
      category: "Updated category",
      purchasePricePaise: 11000,
      sellingPricePaise: 26000,
      minimumStock: 2,
      expiryDate: null,
      stock: 0,
    }, "PATCH");
    assert.equal(updatedProduct.status, 200);
    assert.equal(updatedProduct.body.data.name, "Product One Updated");
    assert.equal(updatedProduct.body.data.purchasePricePaise, 11000);
    assert.equal(updatedProduct.body.data.stock, 5);
    assert.equal((await request(`/api/products/${productB._id}`, tokenA, {
      name: "Cross-shop product",
      sku: "TWO-1",
      purchasePricePaise: 10000,
      sellingPricePaise: 25000,
    }, "PATCH")).status, 404);
    assert.equal((await request(`/api/products/${productA._id}`, staffToken, {
      name: "Unauthorized edit",
      sku: "ONE-1",
      purchasePricePaise: 11000,
      sellingPricePaise: 26000,
    }, "PATCH")).status, 403);

    const adjustment = await request(`/api/products/${productA._id}/adjust`, tokenA, {
      quantity: 3,
      reason: "Stock count correction",
    });
    assert.equal(adjustment.status, 200);
    assert.equal(adjustment.body.data.stock, 8);
    const movement = await StockMovement.findOne({
      shop: shopA._id,
      product: productA._id,
      type: "Adjustment",
      reason: "Stock count correction",
    });
    assert.equal(movement.quantity, 3);
    assert.equal(movement.balanceAfter, 8);
    assert.equal((await request(`/api/products/${productA._id}/adjust`, tokenA, {
      quantity: -9,
      reason: "Invalid removal",
    })).status, 422);
    assert.equal((await request(`/api/products/${productA._id}/adjust`, tokenA, {
      quantity: 0,
    })).status, 400);
    assert.equal((await Product.findById(productA._id)).stock, 8);
    const stockRestored = await request(`/api/products/${productA._id}/adjust`, tokenA, {
      quantity: -3,
      reason: "Restore test stock",
    });
    assert.equal(stockRestored.body.data.stock, 5);

    const updatedSupplier = await request(`/api/suppliers/${supplierA._id}`, tokenA, {
      name: "Supplier One Updated",
      phone: "9876543210",
      email: "supplier@example.test",
      address: "Updated address",
      outstandingPaise: 0,
    }, "PATCH");
    assert.equal(updatedSupplier.status, 200);
    assert.equal(updatedSupplier.body.data.name, "Supplier One Updated");
    assert.equal(updatedSupplier.body.data.outstandingPaise, 30000);
    assert.equal((await request(`/api/suppliers/${supplierA._id}`, tokenB, {
      name: "Cross-shop supplier",
      phone: "",
      email: "",
      address: "",
    }, "PATCH")).status, 404);
    assert.equal((await request(`/api/suppliers/${supplierA._id}`, staffToken, {
      name: "Unauthorized supplier edit",
      phone: "",
      email: "",
      address: "",
    }, "PATCH")).status, 403);
  });

  await t.test("persists owner shop settings and restricts access", async () => {
    const current = await request("/api/shops/current", tokenA);
    assert.equal(current.status, 200);
    assert.equal(current.body.data.name, "One Test Shop");

    const updated = await request("/api/shops/current", tokenA, {
      name: "One Updated Shop",
      businessType: "wholesaler",
      phone: "9876543210",
      email: "owner@example.test",
      address: "Updated business address",
    }, "PATCH");
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.businessType, "wholesaler");
    assert.equal((await Shop.findById(shopA._id)).address, "Updated business address");
    const warehouseOperations = await request("/api/business-operations", tokenA);
    assert.equal(warehouseOperations.status, 200);
    assert.equal(warehouseOperations.body.operationType, "warehouse");
    const warehouse = await request("/api/business-operations", tokenA, {
      title: "Main warehouse",
      reference: "WH-01",
      location: "North storage",
      status: "Active",
    });
    assert.equal(warehouse.status, 201);
    assert.equal(warehouse.body.data.operationType, "warehouse");
    assert.equal((await request("/api/business-operations", tokenB)).status, 404);
    const distributorType = await request("/api/shops/current", tokenA, {
      name: "One Updated Shop",
      businessType: "distributor",
      phone: "9876543210",
      email: "owner@example.test",
      address: "Updated business address",
    }, "PATCH");
    assert.equal(distributorType.status, 200);
    assert.equal((await request("/api/business-operations", tokenA)).body.operationType, "supply");
    assert.equal((await BusinessOperation.findById(warehouse.body.data._id)).operationType, "warehouse");
    const stockBeforeSupply = (await Product.findById(productA._id)).stock;
    const supply = await request("/api/business-operations", tokenA, {
      title: "Test delivery",
      productId: String(productA._id),
      quantity: 2,
      status: "Ordered",
    });
    assert.equal(supply.status, 201);
    assert.equal((await Product.findById(productA._id)).stock, stockBeforeSupply);
    const deliveredSupply = await request(`/api/business-operations/${supply.body.data._id}`, tokenA, {
      status: "Delivered",
    }, "PATCH");
    assert.equal(deliveredSupply.status, 200);
    assert.equal((await Product.findById(productA._id)).stock, stockBeforeSupply + 2);
    const editedSupply = await request(`/api/business-operations/${supply.body.data._id}`, tokenA, {
      quantity: 3,
    }, "PATCH");
    assert.equal(editedSupply.status, 200);
    assert.equal((await Product.findById(productA._id)).stock, stockBeforeSupply + 3);
    const cancelledSupply = await request(`/api/business-operations/${supply.body.data._id}`, tokenA, {
      status: "Cancelled",
    }, "PATCH");
    assert.equal(cancelledSupply.status, 200);
    assert.equal((await Product.findById(productA._id)).stock, stockBeforeSupply);
    const manufacturerType = await request("/api/shops/current", tokenA, {
      name: "One Updated Shop",
      businessType: "manufacturer",
      phone: "9876543210",
      email: "owner@example.test",
      address: "Updated business address",
    }, "PATCH");
    assert.equal(manufacturerType.status, 200);
    const productStockBeforeProduction = (await Product.findById(productA._id)).stock;
    const rawMaterial = await Product.create({
      shop: shopA._id,
      name: "Test raw material",
      sku: `RAW-${Date.now()}`,
      purchasePricePaise: 10000,
      sellingPricePaise: 15000,
      stock: 5,
    });
    const materialStockBeforeProduction = rawMaterial.stock;
    const production = await request("/api/business-operations", tokenA, {
      title: "Test production batch",
      productId: String(productA._id),
      quantity: 2,
      materialProductId: String(rawMaterial._id),
      materialQuantity: 3,
      status: "Planned",
    });
    assert.equal(production.status, 201);
    const completedProduction = await request(`/api/business-operations/${production.body.data._id}`, tokenA, {
      status: "Completed",
    }, "PATCH");
    assert.equal(completedProduction.status, 200);
    assert.equal((await Product.findById(productA._id)).stock, productStockBeforeProduction + 2);
    assert.equal((await Product.findById(rawMaterial._id)).stock, materialStockBeforeProduction - 3);
    const cancelledProduction = await request(`/api/business-operations/${production.body.data._id}`, tokenA, {
      status: "Cancelled",
    }, "PATCH");
    assert.equal(cancelledProduction.status, 200);
    assert.equal((await Product.findById(productA._id)).stock, productStockBeforeProduction);
    assert.equal((await Product.findById(rawMaterial._id)).stock, materialStockBeforeProduction);
    const freelancerType = await request("/api/shops/current", tokenA, {
      name: "One Updated Shop",
      businessType: "freelancer",
      phone: "9876543210",
      email: "owner@example.test",
      address: "Updated business address",
    }, "PATCH");
    assert.equal(freelancerType.status, 200);
    assert.equal((await request("/api/business-operations", tokenA)).body.operationType, "project");
    assert.equal((await request("/auth/me", tokenA)).body.shop.businessType, "freelancer");
    const invalidProjectPayment = await request("/api/business-operations", tokenA, {
      title: "Website redesign",
      partyName: "Project Client",
      amountPaise: 10000,
      paidPaise: 12000,
      status: "In progress",
    });
    assert.equal(invalidProjectPayment.status, 400);
    const cashBeforeProject = (await request("/api/cashbook", tokenA)).body.summary.currentBalancePaise;
    const profitBeforeProject = (await request("/api/reports/summary", tokenA)).body.data.netProfitPaise;
    const project = await request("/api/business-operations", tokenA, {
      title: "Website redesign",
      partyName: "Project Client",
      amountPaise: 10000,
      paidPaise: 5000,
      status: "In progress",
    });
    assert.equal(project.status, 201);
    assert.equal(project.body.data.paidPaise, 5000);
    assert.ok(project.body.data.cashTransaction);
    assert.equal((await request("/api/cashbook", tokenA)).body.summary.currentBalancePaise, cashBeforeProject + 5000);
    assert.equal((await request("/api/reports/summary", tokenA)).body.data.netProfitPaise, profitBeforeProject + 5000);
    const updatedProject = await request(`/api/business-operations/${project.body.data._id}`, tokenA, {
      status: "Completed",
    }, "PATCH");
    assert.equal(updatedProject.status, 200, JSON.stringify(updatedProject.body));
    assert.equal(updatedProject.body.data.status, "Completed");
    assert.equal((await Transaction.countDocuments({ businessOperation: project.body.data._id, type: "Business Receipt" })), 1);
    const updatedPayment = await request(`/api/business-operations/${project.body.data._id}`, tokenA, {
      paidPaise: 6500,
    }, "PATCH");
    assert.equal(updatedPayment.status, 200);
    assert.equal((await request("/api/cashbook", tokenA)).body.summary.currentBalancePaise, cashBeforeProject + 6500);
    assert.equal((await Transaction.countDocuments({ businessOperation: project.body.data._id, type: "Business Receipt" })), 1);
    const clearedPayment = await request(`/api/business-operations/${project.body.data._id}`, tokenA, {
      paidPaise: 0,
    }, "PATCH");
    assert.equal(clearedPayment.status, 200);
    assert.equal((await request("/api/cashbook", tokenA)).body.summary.currentBalancePaise, cashBeforeProject);
    const restoredPayment = await request(`/api/business-operations/${project.body.data._id}`, tokenA, {
      paidPaise: 2000,
    }, "PATCH");
    assert.equal(restoredPayment.status, 200);
    const reversedBusinessReceipt = await request(
      `/api/transactions/${restoredPayment.body.data.cashTransaction}/reverse`,
      tokenA,
      {},
    );
    assert.equal(reversedBusinessReceipt.status, 201);
    const projectAfterReversal = await BusinessOperation.findById(project.body.data._id).lean();
    assert.equal(projectAfterReversal.paidPaise, 0);
    assert.equal(projectAfterReversal.cashTransaction, null);
    assert.equal((await request("/api/cashbook", tokenA)).body.summary.currentBalancePaise, cashBeforeProject);
    assert.equal((await request("/api/shops/current", staffToken)).status, 403);
    assert.equal((await request("/api/shops/current", tokenA, {
      name: "",
      businessType: "invalid",
      phone: "",
      email: "not-an-email",
      address: "",
    }, "PATCH")).status, 400);
    assert.equal((await Shop.findById(shopA._id)).name, "One Updated Shop");
  });

  await t.test("records partial sales and purchase returns with refunds and snapshots", async () => {
    const sale = await request("/api/transactions/sale", tokenA, {
      customerId: String(customerA._id),
      amountPaidPaise: 4000,
      paymentMethod: "Cash",
      items: [{ productId: String(productA._id), quantity: 2, unitPricePaise: 20000, gstPercent: 10 }],
    });
    assert.equal(sale.status, 201);
    const invoice = await Invoice.findOne({ shop: shopA._id, transaction: sale.body.data._id });
    assert.equal(invoice.totalPaise, 44000);
    assert.equal((await Product.findById(productA._id)).stock, 3);
    assert.equal((await request(`/api/transactions/${sale.body.data._id}/return`, staffToken, {
      items: [{ lineIndex: 0, quantity: 1 }],
    })).status, 403);

    const firstReturn = await request(`/api/transactions/${sale.body.data._id}/return`, tokenA, {
      items: [{ lineIndex: 0, quantity: 1 }],
      paymentMethod: "UPI",
    });
    assert.equal(firstReturn.status, 201);
    assert.equal(firstReturn.body.data.type, "Sales Return");
    assert.equal(firstReturn.body.data.amountPaise, 22000);
    assert.equal(firstReturn.body.data.balanceAdjustmentPaise, 22000);
    assert.equal(firstReturn.body.data.amountPaidPaise, 0);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 18000);
    assert.equal((await Product.findById(productA._id)).stock, 4);

    const secondReturn = await request(`/api/transactions/${sale.body.data._id}/return`, tokenA, {
      items: [{ lineIndex: 0, quantity: 1 }],
      paymentMethod: "UPI",
    });
    assert.equal(secondReturn.body.data.amountPaise, 22000);
    assert.equal(secondReturn.body.data.balanceAdjustmentPaise, 18000);
    assert.equal(secondReturn.body.data.amountPaidPaise, 4000);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);
    const returnedInvoice = await Invoice.findById(invoice._id);
    assert.equal(returnedInvoice.returnedPaise, 44000);
    assert.equal(returnedInvoice.returnedGstPaise, 4000);
    assert.equal(returnedInvoice.amountPaidPaise, 0);
    assert.equal(returnedInvoice.status, "Returned");
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await request(`/api/transactions/${sale.body.data._id}/return`, tokenA, {
      items: [{ lineIndex: 0, quantity: 1 }],
    })).status, 422);
    assert.equal((await request(`/api/transactions/${sale.body.data._id}/reverse`, tokenA, {})).status, 422);

    const salesSummary = await request("/api/reports/summary", tokenA);
    assert.equal(salesSummary.body.data.salesPaise, 0);
    assert.equal(salesSummary.body.data.gstCollectedPaise, 0);
    const customerRefund = await request("/api/cashbook", tokenA);
    assert.equal(customerRefund.body.data.find((entry) => entry.id === secondReturn.body.data._id).amountPaise, 4000);

    assert.equal((await request(`/api/transactions/${secondReturn.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Invoice.findById(invoice._id)).returnedPaise, 22000);
    assert.equal((await Product.findById(productA._id)).stock, 4);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 18000);
    const partiallyReturnedSummary = await request("/api/reports/summary", tokenA);
    assert.equal(partiallyReturnedSummary.body.data.salesPaise, 22000);
    assert.equal(partiallyReturnedSummary.body.data.gstCollectedPaise, 2000);
    assert.equal(partiallyReturnedSummary.body.data.receivedPaise, 8000);
    assert.equal((await request(`/api/transactions/${firstReturn.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Invoice.findById(invoice._id)).returnedPaise, 0);
    assert.equal((await Product.findById(productA._id)).stock, 3);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 40000);
    assert.equal((await request(`/api/transactions/${sale.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await Customer.findById(customerA._id)).outstandingPaise, 0);

    const returnSupplier = await Supplier.create({
      shop: shopA._id,
      name: "Return Supplier",
      outstandingPaise: 0,
    });
    const purchase = await request("/api/transactions/purchase", tokenA, {
      supplierId: String(returnSupplier._id),
      amountPaidPaise: 22000,
      paymentMethod: "Cash",
      items: [{ productId: String(productA._id), quantity: 2 }],
    });
    assert.equal(purchase.status, 201);
    await Product.updateOne({ _id: productA._id }, { $set: { name: "Renamed after purchase", purchasePricePaise: 99000 } });
    await Supplier.updateOne({ _id: returnSupplier._id }, { $set: { name: "Renamed supplier" } });
    const purchaseList = await request("/api/transactions", tokenA);
    const purchaseRow = purchaseList.body.data.find((item) => item._id === purchase.body.data._id);
    assert.equal(purchaseRow.supplierName, "Return Supplier");
    assert.deepEqual(purchaseRow.items.map((item) => [
      item.name,
      item.unitPricePaise,
      item.returnableQuantity,
    ]), [["Product One Updated", 11000, 2]]);

    const purchaseReturn = await request(`/api/transactions/${purchase.body.data._id}/return`, tokenA, {
      items: [{ productId: String(productA._id), quantity: 1 }],
      paymentMethod: "Bank",
    });
    assert.equal(purchaseReturn.status, 201);
    assert.equal(purchaseReturn.body.data.type, "Purchase Return");
    assert.equal(purchaseReturn.body.data.amountPaise, 11000);
    assert.equal(purchaseReturn.body.data.amountPaidPaise, 11000);
    assert.equal((await Supplier.findById(returnSupplier._id)).outstandingPaise, 0);
    assert.equal((await Product.findById(productA._id)).stock, 6);
    const purchaseReturnSummary = await request("/api/reports/summary", tokenA);
    assert.equal(purchaseReturnSummary.body.data.purchasesPaise, 11000);
    assert.equal(purchaseReturnSummary.body.data.paidToSuppliersPaise, 11000);
    const supplierRefund = await request("/api/cashbook", tokenA);
    assert.equal(supplierRefund.body.data.find((entry) => entry.id === purchaseReturn.body.data._id).type, "Received");

    assert.equal((await request(`/api/transactions/${purchaseReturn.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 7);
    const reversedPurchaseReturnSummary = await request("/api/reports/summary", tokenA);
    assert.equal(reversedPurchaseReturnSummary.body.data.purchasesPaise, 22000);
    assert.equal(reversedPurchaseReturnSummary.body.data.paidToSuppliersPaise, 22000);
    assert.equal((await request(`/api/transactions/${purchase.body.data._id}/reverse`, tokenA, {})).status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
  });

  await t.test("creates shop-scoped debtor and creditor vouchers", async () => {
    const voucherSupplier = await Supplier.create({
      shop: shopA._id,
      name: "Voucher Supplier",
      phone: randomPhone(),
    });

    const voucher = await request("/api/vouchers", tokenA, {
      reference: "SALE-MANUAL-001",
      voucherDate: "2026-12-01T00:00:00.000Z",
      voucherType: "Sale",
      partyType: "Debtor",
      partyId: String(customerA._id),
      amountPaise: 12500,
      narration: "Opening cash entry",
    });
    assert.equal(voucher.status, 201);
    assert.equal(voucher.body.data.reference, "SALE-MANUAL-001");
    assert.equal(voucher.body.data.voucherType, "Sale");
    assert.equal(voucher.body.data.partyType, "Debtor");
    assert.equal(voucher.body.data.partyName, "Customer One");
    assert.equal(voucher.body.data.amountPaise, 12500);
    assert.equal((await request("/api/vouchers", tokenA, {
      reference: "SALE-MANUAL-001",
      voucherDate: "2026-12-01T00:00:00.000Z",
      voucherType: "Sale",
      partyType: "Debtor",
      partyId: String(customerA._id),
      amountPaise: 100,
    })).status, 409);
    assert.equal((await request("/api/vouchers", tokenB)).body.data.length, 0);
    assert.equal((await request("/api/vouchers", tokenB, {
      reference: "FOREIGN-PARTY",
      voucherDate: "2026-12-01T00:00:00.000Z",
      voucherType: "Sale",
      partyType: "Debtor",
      partyId: String(customerA._id),
      amountPaise: 100,
    })).status, 400);
    assert.equal((await request("/api/vouchers", tokenA, {
      reference: "WRONG-PARTY-SHOP",
      voucherDate: "2026-12-01T00:00:00.000Z",
      voucherType: "Sale",
      partyType: "Debtor",
      partyId: String(customerB._id),
      amountPaise: 100,
    })).status, 400);
    const creditorVoucher = await request("/api/vouchers", tokenA, {
      reference: "PUR-MANUAL-001",
      voucherDate: "2026-12-01T00:00:00.000Z",
      voucherType: "Purchase",
      partyType: "Creditor",
      partyId: String(voucherSupplier._id),
      amountPaise: 100,
    });
    assert.equal(creditorVoucher.status, 201);
    assert.equal(creditorVoucher.body.data.reference, "PUR-MANUAL-001");
    assert.equal(creditorVoucher.body.data.voucherType, "Purchase");
    assert.equal(creditorVoucher.body.data.partyType, "Creditor");
    assert.equal(creditorVoucher.body.data.partyName, "Voucher Supplier");
  });

  await t.test("tracks fractional inventory quantities in the selected product unit", async () => {
    const productResult = await request("/api/products", tokenA, {
      name: "Loose Rice",
      unit: "kg",
      category: "Grains",
      purchasePricePaise: 10000,
      sellingPricePaise: 20000,
      stock: 2.5,
      minimumStock: 0.5,
    });
    assert.equal(productResult.status, 201);
    const weightedProduct = productResult.body.data;
    assert.equal(weightedProduct.unit, "kg");
    assert.match(weightedProduct.sku, /^AUTO-/);
    assert.equal((await request(`/api/products/${weightedProduct._id}`, tokenA, {
      name: weightedProduct.name,
      unit: "g",
      category: weightedProduct.category,
      purchasePricePaise: weightedProduct.purchasePricePaise,
      sellingPricePaise: weightedProduct.sellingPricePaise,
      minimumStock: 500,
    }, "PATCH")).status, 422);

    const sale = await request("/api/transactions/sale", tokenA, {
      amountPaidPaise: 10500,
      paymentMethod: "Cash",
      items: [{
        productId: String(weightedProduct._id),
        quantity: 0.5,
        unit: "kg",
        unitPricePaise: 20000,
        gstPercent: 5,
      }],
    });
    assert.equal(sale.status, 201);
    assert.equal(sale.body.data.amountPaise, 10500);
    assert.equal((await Product.findById(weightedProduct._id)).stock, 2);
    const invoice = await Invoice.findOne({ transaction: sale.body.data._id });
    assert.equal(invoice.items[0].quantity, 0.5);
    assert.equal(invoice.items[0].unit, "kg");
    assert.equal(invoice.items[0].gstPaise, 500);

    const wrongUnitSale = await request("/api/transactions/sale", tokenA, {
      amountPaidPaise: 1,
      items: [{
        productId: String(weightedProduct._id),
        quantity: 0.1,
        unit: "L",
      }],
    });
    assert.equal(wrongUnitSale.status, 422);

    const saleReturn = await request(`/api/transactions/${sale.body.data._id}/return`, tokenA, {
      items: [{ lineIndex: 0, quantity: 0.25 }],
    });
    assert.equal(saleReturn.status, 201);
    assert.equal(saleReturn.body.data.amountPaise, 5250);
    assert.equal((await Product.findById(weightedProduct._id)).stock, 2.25);
    const today = new Date().toISOString().slice(0, 10);
    const cashbookAfterReturn = await request(`/api/cashbook?from=${today}&to=${today}`, tokenA);
    const returnedSaleEntry = cashbookAfterReturn.body.data.find((entry) => String(entry.id) === String(sale.body.data._id));
    const returnEntry = cashbookAfterReturn.body.data.find((entry) => String(entry.id) === String(saleReturn.body.data._id));
    assert.equal(returnedSaleEntry.amountPaise, 10500);
    assert.equal(returnedSaleEntry.amountEditable, false);
    assert.equal(returnEntry.amountPaise, 5250);
    assert.equal(returnedSaleEntry.amountPaise - returnEntry.amountPaise, 5250);
    const blockedSaleEdit = await request(`/api/cashbook/${sale.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Attempted returned sale edit",
      amountPaise: 10000,
      paymentMethod: "Cash",
    }, "PATCH");
    assert.equal(blockedSaleEdit.status, 409);

    const purchase = await request("/api/transactions/purchase", tokenA, {
      supplierId: String(supplierA._id),
      amountPaidPaise: 0,
      items: [{
        productId: String(weightedProduct._id),
        quantity: 0.25,
        unit: "kg",
      }],
    });
    assert.equal(purchase.status, 201);
    assert.equal((await Product.findById(weightedProduct._id)).stock, 2.5);
    const purchaseReturn = await request(`/api/transactions/${purchase.body.data._id}/return`, tokenA, {
      items: [{ productId: String(weightedProduct._id), quantity: 0.125 }],
    });
    assert.equal(purchaseReturn.status, 201);
    assert.equal(purchaseReturn.body.data.amountPaise, 1250);
    assert.equal((await Product.findById(weightedProduct._id)).stock, 2.375);
    const stockAdjustment = await request(`/api/products/${weightedProduct._id}/adjust`, tokenA, {
      quantity: 0.125,
      reason: "Fractional unit adjustment test",
    });
    assert.equal(stockAdjustment.status, 200);
    assert.equal(stockAdjustment.body.data.stock, 2.5);
  });

  await t.test("cashbook uses actual paid amounts and reconciles edits", async () => {
    const cashbookCustomer = await Customer.create({
      shop: shopA._id,
      name: "Cashbook Edit Customer",
      phone: randomPhone(),
    });
    const cashbookSupplier = await Supplier.create({
      shop: shopA._id,
      name: "Cashbook Edit Supplier",
    });
    const cashbookProduct = await Product.create({
      shop: shopA._id,
      name: "Cashbook Edit Product",
      sku: `CASHBOOK-${Date.now()}`,
      purchasePricePaise: 1000,
      sellingPricePaise: 2500,
      stock: 10,
      minimumStock: 0,
    });

    const sale = await request("/api/transactions/sale", tokenA, {
      customerId: String(cashbookCustomer._id),
      amountPaidPaise: 1000,
      paymentMethod: "Cash",
      items: [{ productId: String(cashbookProduct._id), quantity: 1, unitPricePaise: 2500 }],
    });
    assert.equal(sale.status, 201);
    const today = new Date().toISOString().slice(0, 10);
    const cashbookBeforeEdit = await request(`/api/cashbook?from=${today}&to=${today}`, tokenA);
    const saleEntry = cashbookBeforeEdit.body.data.find((entry) => String(entry.id) === String(sale.body.data._id));
    assert.equal(saleEntry.amountPaise, 1000);
    assert.equal(saleEntry.amountPaise, sale.body.data.amountPaidPaise);
    assert.notEqual(saleEntry.amountPaise, sale.body.data.amountPaise);

    const saleEdit = await request(`/api/cashbook/${sale.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Corrected sale payment",
      amountPaise: 2000,
      paymentMethod: "UPI",
    }, "PATCH");
    assert.equal(saleEdit.status, 200);
    assert.equal((await Invoice.findOne({ transaction: sale.body.data._id })).amountPaidPaise, 2000);
    assert.equal((await Customer.findById(cashbookCustomer._id)).outstandingPaise, 500);
    assert.equal((await Payment.findOne({ transaction: sale.body.data._id })).amountPaise, 2000);
    assert.equal((await request(`/api/cashbook?from=${today}&to=${today}`, tokenA))
      .body.data.find((entry) => String(entry.id) === String(sale.body.data._id)).amountPaise, 2000);

    const receipt = await request("/api/transactions/payment", tokenA, {
      customerId: String(cashbookCustomer._id),
      amountPaise: 200,
      paymentMethod: "Cash",
      description: "Cashbook edit test receipt",
    });
    assert.equal(receipt.status, 201);
    const receiptEdit = await request(`/api/cashbook/${receipt.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Corrected receipt",
      amountPaise: 100,
      paymentMethod: "Bank",
    }, "PATCH");
    assert.equal(receiptEdit.status, 200);
    assert.equal((await Invoice.findOne({ transaction: sale.body.data._id })).amountPaidPaise, 2100);
    assert.equal((await Customer.findById(cashbookCustomer._id)).outstandingPaise, 400);
    const receiptPayment = await Payment.findOne({ transaction: receipt.body.data._id });
    assert.equal(receiptPayment.amountPaise, 100);
    assert.equal(receiptPayment.allocations[0].amountPaise, 100);

    const purchase = await request("/api/transactions/purchase", tokenA, {
      supplierId: String(cashbookSupplier._id),
      amountPaidPaise: 500,
      paymentMethod: "Cash",
      items: [{ productId: String(cashbookProduct._id), quantity: 1 }],
    });
    assert.equal(purchase.status, 201);
    const purchaseEdit = await request(`/api/cashbook/${purchase.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Corrected purchase payment",
      amountPaise: 800,
      paymentMethod: "Cheque",
    }, "PATCH");
    assert.equal(purchaseEdit.status, 200);
    assert.equal((await Supplier.findById(cashbookSupplier._id)).outstandingPaise, 200);

    const supplierPayment = await request("/api/transactions/supplier-payment", tokenA, {
      supplierId: String(cashbookSupplier._id),
      amountPaise: 100,
      paymentMethod: "Cash",
      description: "Cashbook edit test supplier payment",
    });
    assert.equal(supplierPayment.status, 201);
    const supplierPaymentEdit = await request(`/api/cashbook/${supplierPayment.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Corrected supplier payment",
      amountPaise: 150,
      paymentMethod: "UPI",
    }, "PATCH");
    assert.equal(supplierPaymentEdit.status, 200);
    assert.equal((await Supplier.findById(cashbookSupplier._id)).outstandingPaise, 50);
    assert.equal((await Payment.findOne({ transaction: supplierPayment.body.data._id })).amountPaise, 150);

    const expense = await request("/api/transactions/expense", tokenA, {
      category: "Testing",
      amountPaise: 800,
      paymentMethod: "Cash",
      description: "Cashbook edit test expense",
    });
    assert.equal(expense.status, 201);
    const expenseEdit = await request(`/api/cashbook/${expense.body.data._id}`, tokenA, {
      transactionDate: new Date().toISOString(),
      description: "Corrected expense",
      amountPaise: 500,
      paymentMethod: "Bank",
    }, "PATCH");
    assert.equal(expenseEdit.status, 200);
    assert.equal((await Expense.findOne({ transaction: expense.body.data._id })).amountPaise, 500);

    const deniedStaffEdit = await request(`/api/cashbook/${expense.body.data._id}`, staffToken, {
      transactionDate: new Date().toISOString(),
      description: "Unauthorized edit",
      amountPaise: 500,
      paymentMethod: "Bank",
    }, "PATCH");
    assert.equal(deniedStaffEdit.status, 403);
  });

  await t.test("opening investment seeds the current cash balance and follows real cash movement", async () => {
    const signup = await request("/auth/signup", null, {
      name: "Investment Signup Owner",
      businessName: "Investment Signup Shop",
      email: `investment-${Date.now()}@example.test`,
      phone: randomPhone(),
      role: "retailer",
      password: "investment-test-password",
      openingBalancePaise: 125000,
    }, "POST");
    assert.equal(signup.status, 201);
    const signupShopId = new mongoose.Types.ObjectId(signup.body.shop.id);
    const signupUserId = new mongoose.Types.ObjectId(signup.body.user.id);
    created.shops.push(signupShopId);
    created.users.push(signupUserId);
    assert.equal((await Shop.findById(signupShopId)).openingBalancePaise, 125000);
    const signupCashbook = await request("/api/cashbook", signup.body.accessToken);
    assert.equal(signupCashbook.body.summary.currentBalancePaise, 125000);

    const investmentShop = await createOwner("Investment");
    const investmentCustomer = await Customer.create({
      shop: investmentShop.shop._id,
      name: "Investment Balance Customer",
      phone: randomPhone(),
    });
    const emptyCashbook = await request("/api/cashbook", investmentShop.token);
    assert.equal(emptyCashbook.body.summary.openingBalancePaise, 0);
    assert.equal(emptyCashbook.body.summary.currentBalancePaise, 0);

    const settings = {
      name: investmentShop.shop.name,
      businessType: "retailer",
      openingBalancePaise: 500000,
    };
    const configured = await request("/api/shops/current", investmentShop.token, settings, "PATCH");
    assert.equal(configured.status, 200);
    assert.equal(configured.body.data.openingBalancePaise, 500000);
    const openingBalanceSheet = await request("/api/reports/balance-sheet", investmentShop.token);
    assert.equal(openingBalanceSheet.status, 200);
    assert.equal(openingBalanceSheet.body.data.totalAssetsPaise, 500000);
    assert.equal(
      openingBalanceSheet.body.data.totalAssetsPaise,
      openingBalanceSheet.body.data.totalLiabilitiesAndEquityPaise,
    );

    await createCredit({
      shopId: investmentShop.shop._id,
      actorId: investmentShop.user._id,
      customerId: investmentCustomer._id,
      amountPaise: 80000,
    });
    const receipt = await request("/api/transactions/payment", investmentShop.token, {
      customerId: String(investmentCustomer._id),
      amountPaise: 80000,
      paymentMethod: "Cash",
    });
    assert.equal(receipt.status, 201);

    const expense = await request("/api/transactions/expense", investmentShop.token, {
      category: "Testing",
      amountPaise: 20000,
      paymentMethod: "Cash",
      description: "Investment balance test expense",
    });
    assert.equal(expense.status, 201);
    let cashbook = await request("/api/cashbook", investmentShop.token);
    assert.equal(cashbook.body.summary.currentBalancePaise, 560000);
    const currentBalanceSheet = await request("/api/reports/balance-sheet", investmentShop.token);
    assert.equal(currentBalanceSheet.body.data.assets[0].amountPaise, 560000);
    assert.equal(currentBalanceSheet.body.data.totalAssetsPaise, 560000);

    const editedSettings = await request("/api/shops/current", investmentShop.token, {
      ...settings,
      openingBalancePaise: 600000,
    }, "PATCH");
    assert.equal(editedSettings.status, 200);
    cashbook = await request("/api/cashbook", investmentShop.token);
    assert.equal(cashbook.body.summary.currentBalancePaise, 660000);

    const reversedExpense = await request(`/api/transactions/${expense.body.data._id}/reverse`, investmentShop.token, {});
    assert.equal(reversedExpense.status, 201);
    cashbook = await request("/api/cashbook", investmentShop.token);
    assert.equal(cashbook.body.summary.currentBalancePaise, 680000);

    const reversedReceipt = await request(`/api/transactions/${receipt.body.data._id}/reverse`, investmentShop.token, {});
    assert.equal(reversedReceipt.status, 201);
    cashbook = await request("/api/cashbook", investmentShop.token);
    assert.equal(cashbook.body.summary.currentBalancePaise, 600000);
  });

  await t.test("sale and purchase vouchers affect net profit while expenses reduce it", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const beforeSummary = await request(`/api/reports/summary?from=${today}&to=${today}`, tokenA);
    const beforeCashbook = await request(`/api/cashbook?from=${today}&to=${today}`, tokenA);
    const timestamp = Date.now();
    const saleVoucher = await request("/api/vouchers", tokenA, {
      reference: `REPORT-SALE-${timestamp}`,
      voucherDate: new Date().toISOString(),
      voucherType: "Sale",
      partyType: "Debtor",
      partyId: String(customerA._id),
      amountPaise: 10000,
      narration: "Income report test",
    });
    assert.equal(saleVoucher.status, 201);
    const purchaseVoucher = await request("/api/vouchers", tokenA, {
      reference: `REPORT-PURCHASE-${timestamp}`,
      voucherDate: new Date().toISOString(),
      voucherType: "Purchase",
      partyType: "Creditor",
      partyId: String(supplierA._id),
      amountPaise: 4000,
      narration: "Purchase report test",
    });
    assert.equal(purchaseVoucher.status, 201);
    const expense = await request("/api/transactions/expense", tokenA, {
      category: "Testing",
      amountPaise: 2000,
      paymentMethod: "Cash",
      description: "Net profit report test expense",
    });
    assert.equal(expense.status, 201);

    const afterSummary = await request(`/api/reports/summary?from=${today}&to=${today}`, tokenA);
    const afterCashbook = await request(`/api/cashbook?from=${today}&to=${today}`, tokenA);
    assert.equal(afterSummary.body.data.saleVouchersPaise - beforeSummary.body.data.saleVouchersPaise, 10000);
    assert.equal(afterSummary.body.data.purchaseVouchersPaise - beforeSummary.body.data.purchaseVouchersPaise, 4000);
    assert.equal(afterSummary.body.data.expensesPaise - beforeSummary.body.data.expensesPaise, 2000);
    assert.equal(afterSummary.body.data.grossProfitPaise, beforeSummary.body.data.grossProfitPaise);
    assert.equal(afterSummary.body.data.netProfitPaise - beforeSummary.body.data.netProfitPaise, 4000);
    assert.equal(afterCashbook.body.summary.netMovementPaise - beforeCashbook.body.summary.netMovementPaise, -2000);

    const saleVoucherDetails = await request(`/api/reports/voucher-activity?type=Sale&from=${today}&to=${today}`, tokenA);
    assert.equal(saleVoucherDetails.body.data.some((voucher) => voucher.reference === saleVoucher.body.data.reference), true);
    const purchaseVoucherDetails = await request(`/api/reports/voucher-activity?type=Purchase&from=${today}&to=${today}`, tokenA);
    assert.equal(purchaseVoucherDetails.body.data.some((voucher) => voucher.reference === purchaseVoucher.body.data.reference), true);
  });

  await t.test("protects the Super Admin portal and manages company subscriptions", async () => {
    const envKeys = ["SUPER_ADMIN_EMAIL", "SUPER_ADMIN_PASSWORD", "SUPER_ADMIN_JWT_SECRET"];
    const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    process.env.SUPER_ADMIN_EMAIL = "platform-admin@example.test";
    process.env.SUPER_ADMIN_PASSWORD = "safe-test-password";
    process.env.SUPER_ADMIN_JWT_SECRET = "test-super-admin-jwt-secret-at-least-32-characters";
    try {
      assert.equal((await request("/api/super-admin/dashboard")).status, 401);
      assert.equal((await request("/api/super-admin/dashboard", tokenA)).status, 401);
      assert.equal((await request("/api/super-admin/login", null, {
        email: "platform-admin@example.test",
        password: "wrong-password",
      })).status, 401);

      const login = await request("/api/super-admin/login", null, {
        email: "platform-admin@example.test",
        password: "safe-test-password",
      });
      assert.equal(login.status, 200);
      const adminToken = login.body.accessToken;
      assert.equal((await request("/api/super-admin/demo-data", adminToken)).status, 404);
      assert.equal((await request("/api/super-admin/demo-data", adminToken, {})).status, 404);
      const dashboard = await request("/api/super-admin/dashboard", adminToken);
      assert.equal(dashboard.status, 200);
      assert.ok(dashboard.body.data.totalCompanies >= 2);

      const loginTrackingSignup = await request("/auth/signup", null, {
        name: "Tracked Activity Owner",
        businessName: "Tracked Activity Shop",
        email: `tracked-activity-${Date.now()}@example.test`,
        phone: randomPhone(),
        role: "retailer",
        password: "tracked-activity-password",
      });
      assert.equal(loginTrackingSignup.status, 201);
      const trackedShopId = new mongoose.Types.ObjectId(loginTrackingSignup.body.shop.id);
      const trackedUserId = new mongoose.Types.ObjectId(loginTrackingSignup.body.user.id);
      created.shops.push(trackedShopId);
      created.users.push(trackedUserId);
      const signupActivity = (await Shop.findById(trackedShopId)).lastLoginAt;
      await new Promise((resolve) => setTimeout(resolve, 5));
      const trackedLogin = await request("/auth/login", null, {
        email: loginTrackingSignup.body.user.email,
        password: "tracked-activity-password",
      });
      assert.equal(trackedLogin.status, 200);
      assert.ok((await Shop.findById(trackedShopId)).lastLoginAt > signupActivity);
      assert.ok((await User.findById(trackedUserId)).lastLoginAt);

      await Shop.updateOne(
        { _id: shopA._id },
        { $set: { lastLoginAt: new Date(Date.now() - 61 * 24 * 60 * 60 * 1000) } },
      );
      const inactiveSearch = await request("/api/super-admin/companies?search=One&activity=Inactive", adminToken);
      assert.equal(inactiveSearch.status, 200);
      assert.equal(inactiveSearch.body.data.some((company) => company.id === String(shopA._id)), true);
      assert.equal(inactiveSearch.body.data.find((company) => company.id === String(shopA._id)).activityStatus, "Inactive");

      const details = await request(`/api/super-admin/companies/${shopA._id}`, adminToken);
      assert.equal(details.status, 200);
      assert.equal(details.body.data.users.some((user) => user.id === String(ownerA._id)), true);

      const candidates = await request(
        `/api/super-admin/companies/${shopA._id}/users/candidates?search=${encodeURIComponent(ownerB.email)}`,
        adminToken,
      );
      assert.equal(candidates.status, 200);
      assert.equal(candidates.body.data.some((user) => user.id === String(ownerB._id)), true);
      const addedMember = await request(`/api/super-admin/companies/${shopA._id}/users`, adminToken, {
        userId: String(ownerB._id),
        role: "Manager",
        department: "Engineering",
      });
      assert.equal(addedMember.status, 201);
      assert.equal(addedMember.body.data.role, "Manager");
      assert.equal(addedMember.body.data.department, "Engineering");
      assert.equal(addedMember.body.data.active, true);
      assert.equal(addedMember.body.data.permissions.reports, true);
      assert.equal((await request(
        `/api/super-admin/companies/${shopA._id}/users/candidates?search=${encodeURIComponent(ownerB.email)}`,
        adminToken,
      )).body.data.length, 0);

      const updateMember = await request(`/api/super-admin/companies/${shopA._id}/users/${ownerB._id}`, adminToken, {
        role: "Staff",
        department: "Finance",
        active: false,
        permissions: {
          customers: false,
          transactions: true,
          inventory: true,
          reports: false,
          settings: false,
        },
      }, "PATCH");
      assert.equal(updateMember.status, 200);
      assert.equal(updateMember.body.data.department, "Finance");
      assert.equal(updateMember.body.data.active, false);
      const ownerBShopToken = signAccessToken(ownerB, shopA.id);
      assert.equal((await request("/api/customers", ownerBShopToken)).status, 403);
      const lastOwnerChange = await request(`/api/super-admin/companies/${shopA._id}/users/${ownerA._id}`, adminToken, {
        active: false,
      }, "PATCH");
      assert.equal(lastOwnerChange.status, 409);

      const reactivatedMember = await request(`/api/super-admin/companies/${shopA._id}/users/${ownerB._id}`, adminToken, {
        active: true,
        permissions: {
          customers: true,
          transactions: true,
          inventory: true,
          reports: false,
          settings: false,
        },
      }, "PATCH");
      assert.equal(reactivatedMember.status, 200);
      assert.equal((await request("/api/customers", ownerBShopToken)).status, 200);
      const currentMembership = await request("/auth/me", ownerBShopToken);
      assert.equal(currentMembership.status, 200);
      assert.equal(currentMembership.body.shop.permissions.customers, true);
      assert.equal(currentMembership.body.shop.permissions.reports, false);
      const switchedShop = await request(`/api/shops/${shopB._id}/switch`, ownerBShopToken, {});
      assert.equal(switchedShop.status, 200);
      assert.equal(switchedShop.body.shop.id, String(shopB._id));
      const switchedMembership = await request("/auth/me", switchedShop.body.accessToken);
      assert.equal(switchedMembership.body.shop.id, String(shopB._id));
      assert.equal(switchedMembership.body.shop.role, "Owner");
      const realMembers = await request(`/api/super-admin/companies/${shopA._id}/users`, adminToken);
      assert.equal(realMembers.status, 200);
      assert.equal(realMembers.body.data.find((user) => user.id === String(ownerB._id)).department, "Finance");

      const subscription = await request(`/api/super-admin/companies/${shopA._id}/subscription`, adminToken, {
        subscriptionPlan: "Premium",
        paymentStatus: "Paid",
        subscriptionStartedAt: "2026-12-01",
        subscriptionExpiresAt: "2027-12-01",
      }, "PATCH");
      assert.equal(subscription.status, 200);
      assert.equal(subscription.body.data.subscriptionPlan, "Premium");
      assert.equal(subscription.body.data.paymentStatus, "Paid");
      const invalidFreePayment = await request(`/api/super-admin/companies/${shopA._id}/subscription`, adminToken, {
        subscriptionPlan: "Free",
        paymentStatus: "Paid",
        subscriptionStartedAt: "",
        subscriptionExpiresAt: "",
      }, "PATCH");
      assert.equal(invalidFreePayment.status, 400);

      const ownerSearch = await request(`/api/super-admin/owners?search=${encodeURIComponent(ownerA.email)}`, adminToken);
      assert.equal(ownerSearch.status, 200);
      assert.equal(ownerSearch.body.data.some((owner) => owner.id === String(ownerA._id)), true);

      const companyCreation = await request("/api/super-admin/companies", adminToken, {
        ownerId: String(ownerA._id),
        name: "Admin Created Company",
        businessType: "retailer",
        address: "Test address",
      });
      assert.equal(companyCreation.status, 201);
      assert.equal(companyCreation.body.data.accountStatus, "Active");
      const adminCreatedShopId = companyCreation.body.data.id;
      created.shops.push(new mongoose.Types.ObjectId(adminCreatedShopId));
      const adminCreatedShopToken = signAccessToken(ownerA, adminCreatedShopId);

      const suspended = await request(`/api/super-admin/companies/${adminCreatedShopId}/status`, adminToken, {
        accountStatus: "Suspended",
        reason: "Test access pause",
      }, "PATCH");
      assert.equal(suspended.status, 200);
      assert.equal(suspended.body.data.accountStatus, "Suspended");
      assert.equal((await request("/api/customers", adminCreatedShopToken)).status, 403);
      assert.equal((await request(`/api/super-admin/companies?status=Suspended`, adminToken)).body.data.some((company) => company.id === adminCreatedShopId), true);

      const archived = await request(`/api/super-admin/companies/${adminCreatedShopId}/archive`, adminToken, {
        reason: "Test archive request",
      });
      assert.equal(archived.status, 200);
      assert.equal(archived.body.data.accountStatus, "Archived");
      assert.equal((await request("/api/customers", adminCreatedShopToken)).status, 403);
      const archivedList = await request("/api/super-admin/companies?status=Archived", adminToken);
      assert.equal(archivedList.body.data.some((company) => company.id === adminCreatedShopId), true);

      const restored = await request(`/api/super-admin/companies/${adminCreatedShopId}/restore`, adminToken, {
        reason: "Test restore request",
      });
      assert.equal(restored.status, 200);
      assert.equal(restored.body.data.accountStatus, "Suspended");
      const reactivated = await request(`/api/super-admin/companies/${adminCreatedShopId}/status`, adminToken, {
        accountStatus: "Active",
        reason: "Test access restored",
      }, "PATCH");
      assert.equal(reactivated.status, 200);
      assert.equal((await request("/api/customers", adminCreatedShopToken)).status, 200);

      const auditHistory = await request("/api/super-admin/audit-logs?limit=100", adminToken);
      assert.equal(auditHistory.status, 200);
      const companyActions = auditHistory.body.data
        .filter((entry) => entry.companyId === adminCreatedShopId)
        .map((entry) => entry.action);
      assert.deepEqual(companyActions.slice(0, 4), [
        "company.active",
        "company.restored",
        "company.archived",
        "company.suspended",
      ]);
      assert.equal(companyActions.includes("company.created"), true);
      assert.equal(auditHistory.body.data.some((entry) => entry.action === "subscription.updated" && entry.companyId === String(shopA._id)), true);
      assert.equal(auditHistory.body.data.some((entry) => entry.action === "member.added" && entry.companyId === String(shopA._id)), true);
      assert.equal(auditHistory.body.data.some((entry) => entry.action === "member.updated" && entry.companyId === String(shopA._id)), true);
    } finally {
      for (const key of envKeys) {
        if (previousEnv[key] === undefined) delete process.env[key];
        else process.env[key] = previousEnv[key];
      }
    }
  });
});
