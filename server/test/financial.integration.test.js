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

    const report = await request("/api/reports/summary", tokenA);
    assert.equal(report.status, 200);
    assert.equal(report.body.data.salesPaise, 56506);
    assert.equal(report.body.data.salesCount, 1);
    assert.equal(report.body.data.gstCollectedPaise, 6405);
    assert.equal(report.body.data.grossProfitPaise, 10101);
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
      items: [{ productId: String(productA._id), quantity: 2 }],
    });
    assert.equal(purchase.status, 201);
    assert.equal(purchase.body.data.amountPaise, 20000);
    assert.equal(purchase.body.data.amountPaidPaise, 5000);
    assert.equal((await Product.findById(productA._id)).stock, 7);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 45000);
    const transactionList = await request("/api/transactions", tokenA);
    const purchaseRow = transactionList.body.data.find((item) => item._id === purchase.body.data._id);
    assert.deepEqual(purchaseRow.items.map((item) => [item.name, item.quantity]), [["Product One", 2]]);

    const reversed = await request(`/api/transactions/${purchase.body.data._id}/reverse`, tokenA, {});
    assert.equal(reversed.status, 201);
    assert.equal((await Product.findById(productA._id)).stock, 5);
    assert.equal((await Supplier.findById(supplierA._id)).outstandingPaise, 30000);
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
});
