import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import app from "../src/app.js";
import AuditLog from "../src/models/AuditLog.js";
import Customer from "../src/models/Customer.js";
import Expense from "../src/models/Expense.js";
import Invoice from "../src/models/Invoice.js";
import Payment from "../src/models/Payment.js";
import Product from "../src/models/Product.js";
import Shop from "../src/models/Shop.js";
import Staff from "../src/models/Staff.js";
import StockMovement from "../src/models/StockMovement.js";
import Supplier from "../src/models/Supplier.js";
import Transaction from "../src/models/Transaction.js";
import User from "../src/models/User.js";
import { createCredit } from "../src/services/ledgerService.js";
import { signAccessToken } from "../src/utils/tokens.js";
import { ensureTransactionIndexes } from "../src/utils/ensureTransactionIndexes.js";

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
    signal: AbortSignal.timeout(10000),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error("Set MONGODB_URI to a transaction-capable MongoDB test database before running integration tests.");
  }
  await mongoose.connect(process.env.MONGODB_URI);
  await ensureTransactionIndexes();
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
      Customer.deleteMany(shopFilter),
      Supplier.deleteMany(shopFilter),
      Product.deleteMany(shopFilter),
      Transaction.deleteMany(shopFilter),
      Invoice.deleteMany(shopFilter),
      Payment.deleteMany(shopFilter),
      Expense.deleteMany(shopFilter),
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

    assert.equal((await request("/api/customers", staffToken)).status, 403);
    assert.equal((await request("/api/products", staffToken)).status, 403);
    assert.equal((await request("/api/transactions", staffToken)).status, 200);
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
    assert.equal(report.body.data.grossProfitPaise, 10101);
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
});
