import mongoose from "mongoose";
import Customer from "../models/Customer.js";
import Supplier from "../models/Supplier.js";
import Product from "../models/Product.js";
import Transaction from "../models/Transaction.js";
import StockMovement from "../models/StockMovement.js";
import AuditLog from "../models/AuditLog.js";
import Expense from "../models/Expense.js";
import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";
import Counter from "../models/Counter.js";
import BusinessOperation from "../models/BusinessOperation.js";
import { isValidUnitQuantity } from "../utils/productUnits.js";

function calculateGstPaise(taxablePaise, gstPercent) {
  const rateBasisPoints = BigInt(Math.round(gstPercent * 100));
  const taxPaise = (BigInt(taxablePaise) * rateBasisPoints + 5000n) / 10000n;
  if (taxPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw Object.assign(new Error("Invoice tax exceeds the supported amount."), { statusCode: 422 });
  }
  return Number(taxPaise);
}

function assertSafeInvoiceTotal(amountPaise) {
  if (!Number.isSafeInteger(amountPaise)) {
    throw Object.assign(new Error("Invoice total exceeds the supported amount."), { statusCode: 422 });
  }
}

async function nextReference(prefix, model) {
  const counterId = `reference:${prefix}`;
  let counter = await Counter.findById(counterId).lean();
  if (!counter) {
    const references = await model.find({
      reference: new RegExp(`^${prefix}-(\\d+)$`),
    }).select("reference").lean();
    const initialSequence = references.reduce((highest, item) => {
      const sequence = Number(item.reference.slice(prefix.length + 1));
      return Number.isSafeInteger(sequence) ? Math.max(highest, sequence) : highest;
    }, 1000);
    try {
      await Counter.updateOne(
        { _id: counterId },
        { $setOnInsert: { sequence: initialSequence } },
        { upsert: true },
      );
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  counter = await Counter.findOneAndUpdate(
    { _id: counterId },
    { $inc: { sequence: 1 } },
    { returnDocument: "after" },
  ).lean();
  if (!counter) throw new Error(`Could not allocate a ${prefix} reference.`);
  return `${prefix}-${counter.sequence}`;
}

async function replayIdempotentDuplicate(error, shopId, idempotencyKey) {
  const isIdempotencyDuplicate = error?.code === 11000 && (
    error.keyPattern?.idempotencyKey ||
    error.message?.includes("shop_1_idempotencyKey_1")
  );
  if (!isIdempotencyDuplicate || !idempotencyKey) return null;
  return Transaction.findOne({ shop: shopId, idempotencyKey }).lean();
}

async function audit(session, data) {
  await AuditLog.create([data], { session });
}

async function existingByIdempotency(shopId, idempotencyKey, session) {
  if (!idempotencyKey) return null;
  return Transaction.findOne({ shop: shopId, idempotencyKey }).session(session);
}

function refreshInvoiceStatus(invoice) {
  const netTotalPaise = invoice.totalPaise - (invoice.returnedPaise || 0);
  if (netTotalPaise <= 0) invoice.status = "Returned";
  else if (invoice.amountPaidPaise >= netTotalPaise) invoice.status = "Paid";
  else if ((invoice.returnedPaise || 0) > 0) invoice.status = "Partially Returned";
  else if (invoice.amountPaidPaise > 0) invoice.status = "Partial";
  else invoice.status = "Unpaid";
}

export async function createCredit({ shopId, actorId, customerId, amountPaise, paymentMethod, description, transactionDate, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const customer = await Customer.findOne({ _id: customerId, shop: shopId }).session(session);
      if (!customer) throw Object.assign(new Error("Customer not found in this shop."), { statusCode: 404 });
      if (customer.creditLimitPaise > 0 && customer.outstandingPaise + amountPaise > customer.creditLimitPaise) {
        throw Object.assign(new Error("Credit limit exceeded."), { statusCode: 422 });
      }
      const before = customer.outstandingPaise;
      customer.outstandingPaise += amountPaise;
      await customer.save({ session });
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Credit Given",
        transactionDate: transactionDate ? new Date(transactionDate) : new Date(),
        customer: customer._id,
        amountPaise,
        amountPaidPaise: 0,
        paymentMethod: paymentMethod || "Credit",
        description,
        createdBy: actorId,
      }], { session });
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "CUSTOMER_CREDIT",
        entityType: "Customer",
        entityId: customer._id,
        before: { outstandingPaise: before },
        after: { outstandingPaise: customer.outstandingPaise },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createPayment({ shopId, actorId, customerId, amountPaise, paymentMethod, description, transactionDate, allocations, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const customer = await Customer.findOne({ _id: customerId, shop: shopId }).session(session);
      if (!customer) throw Object.assign(new Error("Customer not found in this shop."), { statusCode: 404 });
      if (amountPaise > customer.outstandingPaise) {
        throw Object.assign(new Error("Payment cannot exceed customer outstanding balance."), { statusCode: 422 });
      }
      const openInvoices = await Invoice.find({
        shop: shopId,
        customer: customer._id,
        status: { $in: ["Unpaid", "Partial", "Partially Returned"] },
      }).sort({ invoiceDate: 1, createdAt: 1 }).session(session);
      let invoiceAllocations = [];
      if (allocations === undefined) {
        let remainingPaise = amountPaise;
        for (const invoice of openInvoices) {
          if (remainingPaise <= 0) break;
          const duePaise = invoice.totalPaise - (invoice.returnedPaise || 0) - invoice.amountPaidPaise;
          const allocationPaise = Math.min(duePaise, remainingPaise);
          if (allocationPaise <= 0) continue;
          invoice.amountPaidPaise += allocationPaise;
          refreshInvoiceStatus(invoice);
          await invoice.save({ session });
          invoiceAllocations.push({ invoice: invoice._id, amountPaise: allocationPaise });
          remainingPaise -= allocationPaise;
        }
      } else {
        const requestedTotal = allocations.reduce((total, allocation) => total + allocation.amountPaise, 0);
        if (requestedTotal > amountPaise) {
          throw Object.assign(new Error("Invoice allocations cannot exceed the payment amount."), { statusCode: 422 });
        }
        const openInvoiceDuePaise = openInvoices.reduce(
          (total, invoice) => total + invoice.totalPaise - (invoice.returnedPaise || 0) - invoice.amountPaidPaise,
          0,
        );
        const nonInvoiceBalancePaise = Math.max(customer.outstandingPaise - openInvoiceDuePaise, 0);
        if (amountPaise - requestedTotal > nonInvoiceBalancePaise) {
          throw Object.assign(new Error("Allocate this payment to open invoices; the unallocated amount exceeds the customer's non-invoice balance."), { statusCode: 422 });
        }
        const invoiceIds = allocations.map((allocation) => allocation.invoiceId);
        if (new Set(invoiceIds).size !== invoiceIds.length) {
          throw Object.assign(new Error("Allocate each invoice only once."), { statusCode: 400 });
        }
        const invoices = await Invoice.find({
          shop: shopId,
          customer: customer._id,
          _id: { $in: invoiceIds },
        }).session(session);
        if (invoices.length !== invoiceIds.length) {
          throw Object.assign(new Error("One or more invoices do not belong to this customer and shop."), { statusCode: 404 });
        }
        const invoiceById = new Map(invoices.map((invoice) => [String(invoice._id), invoice]));
        for (const allocation of allocations) {
          const invoice = invoiceById.get(allocation.invoiceId);
          const duePaise = invoice.totalPaise - (invoice.returnedPaise || 0) - invoice.amountPaidPaise;
          if (allocation.amountPaise > duePaise) {
            throw Object.assign(new Error(`Allocation exceeds the balance due on invoice ${invoice.reference}.`), { statusCode: 422 });
          }
          invoice.amountPaidPaise += allocation.amountPaise;
          refreshInvoiceStatus(invoice);
          await invoice.save({ session });
          invoiceAllocations.push({ invoice: invoice._id, amountPaise: allocation.amountPaise });
        }
      }
      const before = customer.outstandingPaise;
      customer.outstandingPaise -= amountPaise;
      await customer.save({ session });
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Payment Received",
        transactionDate: transactionDate ? new Date(transactionDate) : new Date(),
        customer: customer._id,
        amountPaise,
        amountPaidPaise: amountPaise,
        paymentMethod: paymentMethod || "Cash",
        description,
        createdBy: actorId,
      }], { session });
      await Payment.create([{
        shop: shopId,
        transaction: transaction._id,
        partyType: "Customer",
        party: customer._id,
        amountPaise,
        allocations: invoiceAllocations,
        method: paymentMethod || "Cash",
        createdBy: actorId,
      }], { session });
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "PAYMENT_RECEIVED",
        entityType: "Customer",
        entityId: customer._id,
        before: { outstandingPaise: before },
        after: { outstandingPaise: customer.outstandingPaise },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createSale({ shopId, actorId, customerId, items, amountPaidPaise, paymentMethod, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      let subtotalPaise = 0;
      let gstPaise = 0;
      const resolvedItems = [];
      const quantities = new Map();
      for (const item of items) {
        quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
      }
      for (const [productId, quantity] of quantities) {
        const product = await Product.findOne({ _id: productId, shop: shopId }).session(session);
        if (!product) throw Object.assign(new Error("Product not found in this shop."), { statusCode: 404 });
        if (!isValidUnitQuantity(quantity, product.unit || "piece")) {
          throw Object.assign(new Error(`Quantity must match the unit for ${product.name}.`), { statusCode: 422 });
        }
        if (product.stock + 1e-9 < quantity) throw Object.assign(new Error(`Insufficient stock for ${product.name}.`), { statusCode: 422 });
        resolvedItems.push({ product, quantity });
      }
      const productById = new Map(
        resolvedItems.map(({ product }) => [String(product._id), product]),
      );
      const invoiceItems = items.map((item) => {
        const product = productById.get(item.productId);
        if (!product) throw Object.assign(new Error("Product not found in this shop."), { statusCode: 404 });
        if (item.unit && item.unit !== (product.unit || "piece")) {
          throw Object.assign(new Error(`Submit ${product.name} quantities in ${product.unit || "piece"}.`), { statusCode: 422 });
        }
        const unitPricePaise = item.unitPricePaise ?? product.sellingPricePaise;
        const lineTaxablePaise = Math.round(unitPricePaise * item.quantity);
        assertSafeInvoiceTotal(lineTaxablePaise);
        const lineGstPaise = calculateGstPaise(lineTaxablePaise, item.gstPercent || 0);
        const lineTotalPaise = lineTaxablePaise + lineGstPaise;
        assertSafeInvoiceTotal(lineTotalPaise);
        subtotalPaise += lineTaxablePaise;
        gstPaise += lineGstPaise;
        assertSafeInvoiceTotal(subtotalPaise);
        assertSafeInvoiceTotal(gstPaise);
        return {
          product: product._id,
          name: product.name,
          quantity: item.quantity,
          unit: product.unit || "piece",
          unitPricePaise,
          gstPercent: item.gstPercent || 0,
          taxablePaise: lineTaxablePaise,
          gstPaise: lineGstPaise,
          lineTotalPaise,
        };
      });
      const totalPaise = subtotalPaise + gstPaise;
      assertSafeInvoiceTotal(totalPaise);
      if (amountPaidPaise > totalPaise) throw Object.assign(new Error("Amount paid cannot exceed sale total."), { statusCode: 422 });
      const customer = customerId
        ? await Customer.findOne({ _id: customerId, shop: shopId }).session(session)
        : null;
      if (customerId && !customer) throw Object.assign(new Error("Customer not found in this shop."), { statusCode: 404 });
      const creditPaise = totalPaise - amountPaidPaise;
      if (creditPaise > 0 && !customer) {
        throw Object.assign(new Error("Choose a customer before billing an unpaid amount."), { statusCode: 422 });
      }
      if (customer) {
        if (customer.creditLimitPaise > 0 && customer.outstandingPaise + creditPaise > customer.creditLimitPaise) {
          throw Object.assign(new Error("Customer credit limit exceeded."), { statusCode: 422 });
        }
        customer.outstandingPaise += creditPaise;
        await customer.save({ session });
      }
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Cash Sale",
        customer: customer?._id || null,
        amountPaise: totalPaise,
        amountPaidPaise,
        paymentMethod: paymentMethod || "Cash",
        description: "Sale invoice",
        createdBy: actorId,
      }], { session });
      if (customer && amountPaidPaise > 0) {
        await Payment.create([{
          shop: shopId,
          transaction: transaction._id,
          partyType: "Customer",
          party: customer._id,
          amountPaise: amountPaidPaise,
          method: paymentMethod || "Cash",
          createdBy: actorId,
        }], { session });
      }
      await Invoice.create([{
        shop: shopId,
        customer: customer?._id || null,
        transaction: transaction._id,
        reference: await nextReference("INV", Invoice),
        invoiceDate: transaction.transactionDate,
        items: invoiceItems,
        subtotalPaise,
        discountPaise: 0,
        gstPaise,
        totalPaise,
        amountPaidPaise,
        status: amountPaidPaise === totalPaise ? "Paid" : amountPaidPaise > 0 ? "Partial" : "Unpaid",
        paymentMethod: paymentMethod || "Cash",
        createdBy: actorId,
      }], { session });
      for (const item of resolvedItems) {
        item.product.stock = Math.max(0, item.product.stock - item.quantity);
        await item.product.save({ session });
        await StockMovement.create([{
          shop: shopId,
          product: item.product._id,
          transaction: transaction._id,
          type: "Sale",
          quantity: -item.quantity,
          balanceAfter: item.product.stock,
          unitCostPaise: item.product.purchasePricePaise,
          reason: "Sale",
          createdBy: actorId,
        }], { session });
      }
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "SALE_CREATED",
        entityType: "Transaction",
        entityId: transaction._id,
        before: null,
        after: { amountPaise: totalPaise, amountPaidPaise, customerId: customer?._id || null },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createPurchase({ shopId, actorId, supplierId, items, amountPaidPaise, paymentMethod, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const supplier = await Supplier.findOne({ _id: supplierId, shop: shopId }).session(session);
      if (!supplier) throw Object.assign(new Error("Supplier not found in this shop."), { statusCode: 404 });
      let subtotalPaise = 0;
      let gstPaise = 0;
      const resolvedItems = [];
      const quantities = new Map();
      for (const item of items) {
        quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
      }
      for (const [productId, quantity] of quantities) {
        const product = await Product.findOne({ _id: productId, shop: shopId }).session(session);
        if (!product) throw Object.assign(new Error("Product not found in this shop."), { statusCode: 404 });
        if (!isValidUnitQuantity(quantity, product.unit || "piece")) {
          throw Object.assign(new Error(`Quantity must match the unit for ${product.name}.`), { statusCode: 422 });
        }
        resolvedItems.push({ product, quantity });
      }
      const transactionItems = items.map((item) => {
        const resolved = resolvedItems.find(({ product }) => String(product._id) === item.productId);
        if (!resolved) throw Object.assign(new Error("Product not found in this shop."), { statusCode: 404 });
        if (item.unit && item.unit !== (resolved.product.unit || "piece")) {
          throw Object.assign(new Error(`Submit ${resolved.product.name} quantities in ${resolved.product.unit || "piece"}.`), { statusCode: 422 });
        }
        const taxablePaise = Math.round(resolved.product.purchasePricePaise * item.quantity);
        const lineGstPaise = calculateGstPaise(taxablePaise, item.gstPercent || 0);
        const lineTotalPaise = taxablePaise + lineGstPaise;
        assertSafeInvoiceTotal(lineTotalPaise);
        subtotalPaise += taxablePaise;
        gstPaise += lineGstPaise;
        assertSafeInvoiceTotal(subtotalPaise);
        assertSafeInvoiceTotal(gstPaise);
        return {
          product: resolved.product._id,
          name: resolved.product.name,
          quantity: item.quantity,
          unit: resolved.product.unit || "piece",
          unitPricePaise: resolved.product.purchasePricePaise,
          gstPercent: item.gstPercent || 0,
          gstPaise: lineGstPaise,
          lineTotalPaise,
          unitCostPaise: resolved.product.purchasePricePaise,
        };
      });
      const totalPaise = subtotalPaise + gstPaise;
      assertSafeInvoiceTotal(totalPaise);
      if (amountPaidPaise > totalPaise) throw Object.assign(new Error("Amount paid cannot exceed purchase total."), { statusCode: 422 });
      supplier.outstandingPaise += totalPaise - amountPaidPaise;
      await supplier.save({ session });
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Purchase",
        supplier: supplier._id,
        supplierName: supplier.name,
        items: transactionItems,
        amountPaise: totalPaise,
        amountPaidPaise,
        gstPaise,
        paymentMethod: paymentMethod || "Cash",
        description: "Supplier purchase",
        createdBy: actorId,
      }], { session });
      for (const item of resolvedItems) {
        item.product.stock += item.quantity;
        await item.product.save({ session });
        await StockMovement.create([{
          shop: shopId,
          product: item.product._id,
          transaction: transaction._id,
          type: "Purchase",
          quantity: item.quantity,
          balanceAfter: item.product.stock,
          productName: item.product.name,
          unitCostPaise: item.product.purchasePricePaise,
          reason: "Supplier purchase",
          createdBy: actorId,
        }], { session });
      }
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "PURCHASE_CREATED",
        entityType: "Transaction",
        entityId: transaction._id,
        before: null,
        after: { amountPaise: totalPaise, amountPaidPaise, supplierId: supplier._id },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createReturn({ shopId, actorId, transactionId, items, paymentMethod, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const original = await Transaction.findOne({ _id: transactionId, shop: shopId }).session(session);
      if (!original || !["Cash Sale", "Purchase"].includes(original.type)) {
        throw Object.assign(new Error("Only a completed sale or purchase can be returned."), { statusCode: 404 });
      }
      if (original.status !== "Completed") {
        throw Object.assign(new Error("This transaction is no longer available for returns."), { statusCode: 409 });
      }
      let returnItems = [];
      let amountPaise = 0;
      let gstPaise = 0;
      let customer = null;
      let invoice = null;
      const stockUpdates = [];
      const invoiceLineUpdates = [];
      if (original.type === "Cash Sale") {
        invoice = await Invoice.findOne({
          shop: shopId,
          transaction: original._id,
          status: { $ne: "Reversed" },
        }).session(session);
        if (!invoice) throw Object.assign(new Error("The sale invoice is unavailable for returns."), { statusCode: 404 });
        const saleMovements = await StockMovement.find({
          shop: shopId,
          transaction: original._id,
          type: "Sale",
        }).session(session);
        const unitCosts = new Map(saleMovements.map((movement) => [String(movement.product), movement.unitCostPaise || 0]));
        const seenLines = new Set();
        for (const requestedItem of items) {
          const item = invoice.items[requestedItem.lineIndex];
          if (!item || seenLines.has(requestedItem.lineIndex)) {
            throw Object.assign(new Error("Choose each valid invoice item at most once."), { statusCode: 400 });
          }
          seenLines.add(requestedItem.lineIndex);
          const remainingQuantity = item.quantity - (item.returnedQuantity || 0);
          if (requestedItem.quantity > remainingQuantity + 1e-9) {
            throw Object.assign(new Error(`Return quantity exceeds the remaining quantity for ${item.name}.`), { statusCode: 422 });
          }
          const product = await Product.findOne({ _id: item.product, shop: shopId }).session(session);
          if (!product) throw Object.assign(new Error(`Product ${item.name} no longer exists in this shop.`), { statusCode: 404 });
          if (!isValidUnitQuantity(requestedItem.quantity, item.unit || product.unit || "piece")) {
            throw Object.assign(new Error(`Return quantity must match the unit for ${item.name}.`), { statusCode: 422 });
          }
          const remainingPaise = item.lineTotalPaise - (item.returnedPaise || 0);
          const remainingGstPaise = item.gstPaise - (item.returnedGstPaise || 0);
          const taxablePaise = Math.round(item.unitPricePaise * requestedItem.quantity);
          const returnsRemainingQuantity = requestedItem.quantity >= remainingQuantity - 1e-9;
          const lineGstPaise = returnsRemainingQuantity
            ? remainingGstPaise
            : calculateGstPaise(taxablePaise, item.gstPercent || 0);
          const lineTotalPaise = returnsRemainingQuantity
            ? remainingPaise
            : Math.min(remainingPaise, taxablePaise + lineGstPaise);
          amountPaise += lineTotalPaise;
          gstPaise += lineGstPaise;
          assertSafeInvoiceTotal(amountPaise);
          assertSafeInvoiceTotal(gstPaise);
          item.returnedQuantity = (item.returnedQuantity || 0) + requestedItem.quantity;
          item.returnedPaise = (item.returnedPaise || 0) + lineTotalPaise;
          item.returnedGstPaise = (item.returnedGstPaise || 0) + lineGstPaise;
          invoiceLineUpdates.push({ lineIndex: requestedItem.lineIndex, quantity: requestedItem.quantity });
          product.stock += requestedItem.quantity;
          await product.save({ session });
          stockUpdates.push({
            product,
            quantity: requestedItem.quantity,
            productName: item.name,
            unitCostPaise: unitCosts.get(String(item.product)) || 0,
          });
          returnItems.push({
            product: item.product,
            name: item.name,
            quantity: requestedItem.quantity,
            unit: item.unit || product.unit || "piece",
            lineIndex: requestedItem.lineIndex,
            unitPricePaise: item.unitPricePaise,
            gstPercent: item.gstPercent || 0,
            gstPaise: lineGstPaise,
            lineTotalPaise,
            unitCostPaise: unitCosts.get(String(item.product)) || 0,
          });
        }
        invoice.returnedPaise = (invoice.returnedPaise || 0) + amountPaise;
        invoice.returnedGstPaise = (invoice.returnedGstPaise || 0) + gstPaise;
        customer = original.customer
          ? await Customer.findOne({ _id: original.customer, shop: shopId }).session(session)
          : null;
        const customerBalanceBefore = customer?.outstandingPaise ?? null;
        const invoiceDuePaise = invoice.totalPaise - invoice.returnedPaise - invoice.amountPaidPaise;
        const balanceAdjustmentPaise = customer
          ? Math.min(amountPaise, Math.max(invoiceDuePaise + amountPaise, 0), customer.outstandingPaise)
          : 0;
        const refundPaise = amountPaise - balanceAdjustmentPaise;
        if (refundPaise > invoice.amountPaidPaise) {
          throw Object.assign(new Error("The return refund exceeds payments recorded against this invoice."), { statusCode: 422 });
        }
        original.returnedPaise = (original.returnedPaise || 0) + amountPaise;
        await original.save({ session });
        invoice.amountPaidPaise -= refundPaise;
        refreshInvoiceStatus(invoice);
        await invoice.save({ session });
        if (customer && balanceAdjustmentPaise > 0) {
          customer.outstandingPaise -= balanceAdjustmentPaise;
          await customer.save({ session });
        }
        const [returnTransaction] = await Transaction.create([{
          shop: shopId,
          reference: await nextReference("VCH", Transaction),
          idempotencyKey: idempotencyKey || null,
          type: "Sales Return",
          customer: customer?._id || null,
          returnOf: original._id,
          items: returnItems,
          amountPaise,
          amountPaidPaise: refundPaise,
          balanceAdjustmentPaise,
          gstPaise,
          paymentMethod: refundPaise > 0 ? paymentMethod : "Credit",
          description: `Return for ${original.reference}`,
          createdBy: actorId,
        }], { session });
        for (const update of stockUpdates) {
          await StockMovement.create([{
            shop: shopId,
            product: update.product._id,
            transaction: returnTransaction._id,
            type: "Sales Return",
            quantity: update.quantity,
            balanceAfter: update.product.stock,
            productName: update.productName,
            unitCostPaise: update.unitCostPaise,
            reason: `Return of ${original.reference}`,
            createdBy: actorId,
          }], { session });
        }
        if (refundPaise > 0 && customer) {
          await Payment.create([{
            shop: shopId,
            transaction: returnTransaction._id,
            partyType: "Customer",
            party: customer._id,
            amountPaise: refundPaise,
            method: paymentMethod,
            createdBy: actorId,
          }], { session });
        }
        await audit(session, {
          shop: shopId,
          actor: actorId,
          action: "SALES_RETURN_CREATED",
          entityType: "Transaction",
          entityId: returnTransaction._id,
          before: { outstandingPaise: customerBalanceBefore },
          after: { returnOf: original._id, amountPaise, refundPaise, invoiceLineUpdates },
          ipAddress,
        });
        result = returnTransaction;
        return;
      }
      const supplier = await Supplier.findOne({ _id: original.supplier, shop: shopId }).session(session);
      if (!supplier) throw Object.assign(new Error("The purchase supplier is unavailable."), { statusCode: 404 });
      const movements = await StockMovement.find({
        shop: shopId,
        transaction: original._id,
        type: "Purchase",
      }).session(session);
      const movementByProduct = new Map(movements.map((movement) => [String(movement.product), movement]));
      const seenProducts = new Set();
      for (const requestedItem of items) {
        const movement = movementByProduct.get(requestedItem.productId);
        if (!movement || seenProducts.has(requestedItem.productId)) {
          throw Object.assign(new Error("Choose each valid purchase item at most once."), { statusCode: 400 });
        }
        seenProducts.add(requestedItem.productId);
        const remainingQuantity = movement.quantity - (movement.returnedQuantity || 0);
        if (requestedItem.quantity > remainingQuantity + 1e-9) {
          throw Object.assign(new Error(`Return quantity exceeds the remaining quantity for ${movement.productName || "item"}.`), { statusCode: 422 });
        }
        const product = await Product.findOne({ _id: movement.product, shop: shopId }).session(session);
        if (!product) throw Object.assign(new Error("A product on this purchase no longer exists in this shop."), { statusCode: 404 });
        if (!isValidUnitQuantity(requestedItem.quantity, product.unit || "piece")) {
          throw Object.assign(new Error(`Return quantity must match the unit for ${movement.productName || product.name}.`), { statusCode: 422 });
        }
        if (product.stock + 1e-9 < requestedItem.quantity) {
          throw Object.assign(new Error(`Cannot return ${movement.productName || product.name}; current stock is too low.`), { statusCode: 422 });
        }
        const originalItem = (original.items || []).find((item) => String(item.product) === requestedItem.productId);
        const unitPricePaise = originalItem?.unitPricePaise ?? movement.unitCostPaise ?? 0;
        const gstPercent = originalItem?.gstPercent || 0;
        const taxablePaise = Math.round(requestedItem.quantity * unitPricePaise);
        const returnsRemainingQuantity = requestedItem.quantity >= remainingQuantity - 1e-9;
        const lineGstPaise = returnsRemainingQuantity
          ? Math.max(originalItem?.gstPaise || 0, 0)
          : calculateGstPaise(taxablePaise, gstPercent);
        const lineTotalPaise = taxablePaise + lineGstPaise;
        assertSafeInvoiceTotal(lineTotalPaise);
        amountPaise += lineTotalPaise;
        assertSafeInvoiceTotal(amountPaise);
        gstPaise += lineGstPaise;
        assertSafeInvoiceTotal(gstPaise);
        movement.returnedQuantity = (movement.returnedQuantity || 0) + requestedItem.quantity;
        await movement.save({ session });
        product.stock = Math.max(0, product.stock - requestedItem.quantity);
        await product.save({ session });
        const productName = movement.productName || product.name;
        stockUpdates.push({ product, quantity: requestedItem.quantity, productName, unitCostPaise: movement.unitCostPaise || 0 });
        returnItems.push({
          product: product._id,
          name: productName,
          quantity: requestedItem.quantity,
          unit: product.unit || "piece",
          unitPricePaise,
          gstPercent,
          gstPaise: lineGstPaise,
          lineTotalPaise,
          unitCostPaise: movement.unitCostPaise || 0,
        });
      }
      const balanceAdjustmentPaise = Math.min(amountPaise, supplier.outstandingPaise);
      const refundPaise = amountPaise - balanceAdjustmentPaise;
      supplier.outstandingPaise -= balanceAdjustmentPaise;
      await supplier.save({ session });
      original.returnedPaise = (original.returnedPaise || 0) + amountPaise;
      await original.save({ session });
      const [returnTransaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Purchase Return",
        supplier: supplier._id,
        supplierName: original.supplierName || supplier.name,
        returnOf: original._id,
        items: returnItems,
        amountPaise,
        amountPaidPaise: refundPaise,
        balanceAdjustmentPaise,
        gstPaise,
        paymentMethod: refundPaise > 0 ? paymentMethod : "Credit",
        description: `Return for ${original.reference}`,
        createdBy: actorId,
      }], { session });
      for (const update of stockUpdates) {
        await StockMovement.create([{
          shop: shopId,
          product: update.product._id,
          transaction: returnTransaction._id,
          type: "Purchase Return",
          quantity: -update.quantity,
          balanceAfter: update.product.stock,
          productName: update.productName,
          unitCostPaise: update.unitCostPaise,
          reason: `Return of ${original.reference}`,
          createdBy: actorId,
        }], { session });
      }
      if (refundPaise > 0) {
        await Payment.create([{
          shop: shopId,
          transaction: returnTransaction._id,
          partyType: "Supplier",
          party: supplier._id,
          amountPaise: refundPaise,
          method: paymentMethod,
          createdBy: actorId,
        }], { session });
      }
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "PURCHASE_RETURN_CREATED",
        entityType: "Transaction",
        entityId: returnTransaction._id,
        before: { outstandingPaise: supplier.outstandingPaise + balanceAdjustmentPaise },
        after: { returnOf: original._id, amountPaise, refundPaise, outstandingPaise: supplier.outstandingPaise },
        ipAddress,
      });
      result = returnTransaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createExpense({ shopId, actorId, category, amountPaise, paymentMethod, description, expenseDate, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Expense",
        transactionDate: expenseDate ? new Date(expenseDate) : new Date(),
        amountPaise,
        amountPaidPaise: amountPaise,
        paymentMethod: paymentMethod || "Cash",
        description,
        createdBy: actorId,
      }], { session });
      await Expense.create([{
        shop: shopId,
        transaction: transaction._id,
        category,
        amountPaise,
        paymentMethod: paymentMethod || "Cash",
        description,
        expenseDate: expenseDate ? new Date(expenseDate) : new Date(),
        createdBy: actorId,
      }], { session });
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "EXPENSE_CREATED",
        entityType: "Expense",
        entityId: transaction._id,
        before: null,
        after: { category, amountPaise, paymentMethod },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function createSupplierPayment({ shopId, actorId, supplierId, amountPaise, paymentMethod, description, idempotencyKey, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await existingByIdempotency(shopId, idempotencyKey, session);
      if (existing) { result = existing; return; }
      const supplier = await Supplier.findOne({ _id: supplierId, shop: shopId }).session(session);
      if (!supplier) throw Object.assign(new Error("Supplier not found in this shop."), { statusCode: 404 });
      if (amountPaise > supplier.outstandingPaise) throw Object.assign(new Error("Payment cannot exceed supplier outstanding balance."), { statusCode: 422 });
      const before = supplier.outstandingPaise;
      supplier.outstandingPaise -= amountPaise;
      await supplier.save({ session });
      const [transaction] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        idempotencyKey: idempotencyKey || null,
        type: "Supplier Payment",
        supplier: supplier._id,
        amountPaise,
        amountPaidPaise: amountPaise,
        paymentMethod: paymentMethod || "Cash",
        description,
        createdBy: actorId,
      }], { session });
      await Payment.create([{
        shop: shopId,
        transaction: transaction._id,
        partyType: "Supplier",
        party: supplier._id,
        amountPaise,
        method: paymentMethod || "Cash",
        createdBy: actorId,
      }], { session });
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "SUPPLIER_PAYMENT",
        entityType: "Supplier",
        entityId: supplier._id,
        before: { outstandingPaise: before },
        after: { outstandingPaise: supplier.outstandingPaise },
        ipAddress,
      });
      result = transaction;
    });
    return result;
  } catch (error) {
    const replay = await replayIdempotentDuplicate(error, shopId, idempotencyKey);
    if (replay) return replay;
    throw error;
  } finally {
    await session.endSession();
  }
}

async function updateBillItems({ transaction, shopId, actorId, items, session }) {
  if (!["Cash Sale", "Purchase"].includes(transaction.type)) {
    throw Object.assign(new Error("Only sales and supplier purchase items can be edited."), { statusCode: 422 });
  }
  if ((transaction.returnedPaise || 0) > 0) {
    throw Object.assign(new Error("Items cannot be edited after a return has been recorded."), { statusCode: 422 });
  }
  const productIds = items.map((item) => item.productId);
  if (transaction.type === "Purchase" && new Set(productIds).size !== productIds.length) {
    throw Object.assign(new Error("A product can appear only once on a supplier purchase edit."), { statusCode: 422 });
  }
  const products = await Product.find({
    shop: shopId,
    _id: { $in: productIds },
  }).session(session);
  const productById = new Map(products.map((product) => [String(product._id), product]));
  if (productById.size !== new Set(productIds).size) {
    throw Object.assign(new Error("One or more selected products are unavailable in this shop."), { statusCode: 404 });
  }
  let subtotalPaise = 0;
  let gstPaise = 0;
  const updatedItems = items.map((item) => {
    const product = productById.get(item.productId);
    if (item.unit && item.unit !== (product.unit || "piece")) {
      throw Object.assign(new Error(`Submit ${product.name} quantities in ${product.unit || "piece"}.`), { statusCode: 422 });
    }
    if (!isValidUnitQuantity(item.quantity, product.unit || "piece")) {
      throw Object.assign(new Error(`Quantity must match the unit for ${product.name}.`), { statusCode: 422 });
    }
    const taxablePaise = Math.round(item.unitPricePaise * item.quantity);
    assertSafeInvoiceTotal(taxablePaise);
    const itemGstPaise = calculateGstPaise(taxablePaise, item.gstPercent);
    const lineTotalPaise = taxablePaise + itemGstPaise;
    assertSafeInvoiceTotal(lineTotalPaise);
    subtotalPaise += taxablePaise;
    gstPaise += itemGstPaise;
    assertSafeInvoiceTotal(subtotalPaise);
    assertSafeInvoiceTotal(gstPaise);
    return {
      product: product._id,
      name: product.name,
      quantity: item.quantity,
      unit: product.unit || "piece",
      unitPricePaise: item.unitPricePaise,
      gstPercent: item.gstPercent,
      gstPaise: itemGstPaise,
      lineTotalPaise,
      unitCostPaise: transaction.type === "Purchase" ? item.unitPricePaise : product.purchasePricePaise,
    };
  });
  const totalPaise = subtotalPaise + gstPaise;
  assertSafeInvoiceTotal(totalPaise);
  if (transaction.type === "Cash Sale") {
    const invoice = await Invoice.findOne({
      shop: shopId,
      transaction: transaction._id,
      status: { $ne: "Reversed" },
    }).session(session);
    if (!invoice) throw Object.assign(new Error("The sale invoice is unavailable for editing."), { statusCode: 404 });
    if ((invoice.returnedPaise || 0) > 0 || invoice.items.some((item) => (item.returnedQuantity || 0) > 0)) {
      throw Object.assign(new Error("Items cannot be edited after a return has been recorded."), { statusCode: 422 });
    }
    if (totalPaise < invoice.amountPaidPaise) {
      throw Object.assign(new Error("The edited total cannot be less than the amount already paid."), { statusCode: 422 });
    }
    const oldQuantities = new Map();
    for (const item of invoice.items) {
      const key = String(item.product);
      oldQuantities.set(key, (oldQuantities.get(key) || 0) + item.quantity);
    }
    const newQuantities = new Map();
    for (const item of updatedItems) {
      const key = String(item.product);
      newQuantities.set(key, (newQuantities.get(key) || 0) + item.quantity);
    }
    const movements = await StockMovement.find({
      shop: shopId,
      transaction: transaction._id,
      type: "Sale",
    }).session(session);
    const movementByProduct = new Map(movements.map((movement) => [String(movement.product), movement]));
    for (const productId of new Set([...oldQuantities.keys(), ...newQuantities.keys()])) {
      const product = productById.get(productId)
        || await Product.findOne({ _id: productId, shop: shopId }).session(session);
      if (!product) throw Object.assign(new Error("A product on this sale is unavailable."), { statusCode: 404 });
      const stockChange = (oldQuantities.get(productId) || 0) - (newQuantities.get(productId) || 0);
      if (product.stock + stockChange < -1e-9) {
        throw Object.assign(new Error(`Cannot reduce stock for ${product.name}; later sales have used it.`), { statusCode: 422 });
      }
      product.stock = Math.max(0, product.stock + stockChange);
      await product.save({ session });
      const movement = movementByProduct.get(productId);
      const nextQuantity = newQuantities.get(productId) || 0;
      if (nextQuantity === 0) {
        if (movement) await movement.deleteOne({ session });
      } else if (movement) {
        movement.quantity = -nextQuantity;
        movement.balanceAfter += stockChange;
        await movement.save({ session });
      } else {
        await StockMovement.create([{
          shop: shopId,
          product: product._id,
          transaction: transaction._id,
          type: "Sale",
          quantity: -nextQuantity,
          balanceAfter: product.stock,
          unitCostPaise: product.purchasePricePaise,
          reason: "Sale",
          createdBy: actorId,
        }], { session });
      }
    }
    if (invoice.customer) {
      const customer = await Customer.findOne({ _id: invoice.customer, shop: shopId }).session(session);
      if (!customer) throw Object.assign(new Error("The sale customer is unavailable."), { statusCode: 404 });
      const balanceChange = totalPaise - invoice.totalPaise;
      if (customer.outstandingPaise + balanceChange < 0) {
        throw Object.assign(new Error("Cannot reduce this sale total below payments already applied to the customer balance."), { statusCode: 422 });
      }
      if (balanceChange > 0 && customer.creditLimitPaise > 0 &&
        customer.outstandingPaise + balanceChange > customer.creditLimitPaise) {
        throw Object.assign(new Error("Customer credit limit exceeded by the edited bill."), { statusCode: 422 });
      }
      customer.outstandingPaise += balanceChange;
      await customer.save({ session });
    } else {
      if (invoice.amountPaidPaise !== invoice.totalPaise) {
        throw Object.assign(new Error("A walk-in sale must remain fully paid when its items are edited."), { statusCode: 422 });
      }
      invoice.amountPaidPaise = totalPaise;
      transaction.amountPaidPaise = totalPaise;
    }
    invoice.items = updatedItems.map((item) => ({
      product: item.product,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit || "piece",
      unitPricePaise: item.unitPricePaise,
      gstPercent: item.gstPercent,
      taxablePaise: Math.round(item.unitPricePaise * item.quantity),
      gstPaise: item.gstPaise,
      lineTotalPaise: item.lineTotalPaise,
    }));
    invoice.subtotalPaise = subtotalPaise;
    invoice.gstPaise = gstPaise;
    invoice.totalPaise = totalPaise;
    refreshInvoiceStatus(invoice);
    await invoice.save({ session });
  } else {
    const movements = await StockMovement.find({
      shop: shopId,
      transaction: transaction._id,
      type: "Purchase",
    }).session(session);
    if (movements.some((movement) => (movement.returnedQuantity || 0) > 0)) {
      throw Object.assign(new Error("Items cannot be edited after a return has been recorded."), { statusCode: 422 });
    }
    if (totalPaise < transaction.amountPaidPaise) {
      throw Object.assign(new Error("The edited total cannot be less than the amount already paid."), { statusCode: 422 });
    }
    const supplier = await Supplier.findOne({ _id: transaction.supplier, shop: shopId }).session(session);
    if (!supplier) throw Object.assign(new Error("The purchase supplier is unavailable."), { statusCode: 404 });
    const balanceChange = totalPaise - transaction.amountPaise;
    if (supplier.outstandingPaise + balanceChange < 0) {
      throw Object.assign(new Error("Cannot reduce the purchase total below amounts already settled with this supplier."), { statusCode: 422 });
    }
    supplier.outstandingPaise += balanceChange;
    await supplier.save({ session });
    const oldQuantities = new Map(movements.map((movement) => [String(movement.product), movement.quantity]));
    const movementByProduct = new Map(movements.map((movement) => [String(movement.product), movement]));
    const newQuantities = new Map(updatedItems.map((item) => [String(item.product), item.quantity]));
    for (const productId of new Set([...oldQuantities.keys(), ...newQuantities.keys()])) {
      const product = productById.get(productId)
        || await Product.findOne({ _id: productId, shop: shopId }).session(session);
      if (!product) throw Object.assign(new Error("A product on this purchase is unavailable."), { statusCode: 404 });
      const stockChange = (newQuantities.get(productId) || 0) - (oldQuantities.get(productId) || 0);
      if (product.stock + stockChange < -1e-9) {
        throw Object.assign(new Error(`Cannot reduce stock for ${product.name}; later transactions have used it.`), { statusCode: 422 });
      }
      product.stock = Math.max(0, product.stock + stockChange);
      await product.save({ session });
      const movement = movementByProduct.get(productId);
      const nextItem = updatedItems.find((item) => String(item.product) === productId);
      if (!nextItem) {
        if (movement) await movement.deleteOne({ session });
      } else if (movement) {
        movement.quantity = nextItem.quantity;
        movement.unitCostPaise = nextItem.unitPricePaise;
        movement.productName = nextItem.name;
        movement.balanceAfter += stockChange;
        await movement.save({ session });
      } else {
        await StockMovement.create([{
          shop: shopId,
          product: product._id,
          transaction: transaction._id,
          type: "Purchase",
          quantity: nextItem.quantity,
          balanceAfter: product.stock,
          productName: nextItem.name,
          unitCostPaise: nextItem.unitPricePaise,
          reason: "Supplier purchase",
          createdBy: actorId,
        }], { session });
      }
    }
  }
  transaction.items = updatedItems;
  transaction.amountPaise = totalPaise;
  transaction.gstPaise = gstPaise;
}

export async function updateCashbookEntry({ shopId, actorId, transactionId, transactionDate, description, amountPaise, paymentMethod, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let updated;
    await session.withTransaction(async () => {
      const transaction = await Transaction.findOne({ _id: transactionId, shop: shopId }).session(session);
      if (!transaction) throw Object.assign(new Error("Transaction not found in this shop."), { statusCode: 404 });
      if (transaction.status !== "Completed") {
        throw Object.assign(new Error("Only completed transactions can be edited."), { statusCode: 409 });
      }
      const supportedTypes = ["Cash Sale", "Purchase", "Payment Received", "Supplier Payment", "Expense"];
      if (!supportedTypes.includes(transaction.type)) {
        throw Object.assign(new Error("This cashbook entry cannot be edited."), { statusCode: 422 });
      }
      const amountIsPaidPortion = ["Cash Sale", "Purchase"].includes(transaction.type);
      const currentAmountPaise = amountIsPaidPortion
        ? transaction.amountPaidPaise || 0
        : transaction.amountPaise;
      const amountChanged = amountPaise !== currentAmountPaise;
      const nextPaymentMethod = amountIsPaidPortion && amountPaise === 0 ? "Credit" : paymentMethod;
      if (!Number.isSafeInteger(amountPaise) || amountPaise < 0 ||
        (!amountIsPaidPortion && amountPaise === 0) ||
        (nextPaymentMethod === "Credit" && amountPaise > 0)) {
        throw Object.assign(new Error("Enter a valid payment amount and account."), { statusCode: 422 });
      }
      const before = {
        transactionDate: transaction.transactionDate,
        description: transaction.description,
        amountPaise: transaction.amountPaise,
        amountPaidPaise: transaction.amountPaidPaise,
        paymentMethod: transaction.paymentMethod,
      };
      if (transaction.type === "Cash Sale") {
        const invoice = await Invoice.findOne({ shop: shopId, transaction: transaction._id }).session(session);
        if (!invoice) throw Object.assign(new Error("The invoice for this cashbook entry could not be found."), { statusCode: 404 });
        const customer = transaction.customer
          ? await Customer.findOne({ _id: transaction.customer, shop: shopId }).session(session)
          : null;
        if (transaction.customer && !customer) {
          throw Object.assign(new Error("The customer for this invoice could not be found."), { statusCode: 404 });
        }
        if (amountChanged) {
          if (transaction.returnedPaise > 0) {
            throw Object.assign(new Error("The payment amount cannot be edited after a return has been recorded."), { statusCode: 409 });
          }
          const netTotalPaise = invoice.totalPaise - (invoice.returnedPaise || 0);
          if (amountPaise > netTotalPaise) {
            throw Object.assign(new Error("The payment amount cannot exceed the invoice total."), { statusCode: 422 });
          }
          if (amountPaise < netTotalPaise && !customer) {
            throw Object.assign(new Error("A customer is required when the invoice has a balance due."), { statusCode: 422 });
          }
          const nextInvoicePaidPaise = invoice.amountPaidPaise + amountPaise - currentAmountPaise;
          if (nextInvoicePaidPaise < 0 || nextInvoicePaidPaise > netTotalPaise) {
            throw Object.assign(new Error("This payment cannot be changed because later receipts or returns depend on it."), { statusCode: 422 });
          }
          if (customer) {
            const nextOutstandingPaise = customer.outstandingPaise + currentAmountPaise - amountPaise;
            if (nextOutstandingPaise < 0) {
              throw Object.assign(new Error("The customer balance is too low to increase this payment amount."), { statusCode: 422 });
            }
            if (customer.creditLimitPaise > 0 && nextOutstandingPaise > customer.creditLimitPaise) {
              throw Object.assign(new Error("This change would exceed the customer's credit limit."), { statusCode: 422 });
            }
            customer.outstandingPaise = nextOutstandingPaise;
            await customer.save({ session });
          }
          invoice.amountPaidPaise = nextInvoicePaidPaise;
          refreshInvoiceStatus(invoice);
        }
        invoice.paymentMethod = nextPaymentMethod;
        await invoice.save({ session });
        const payment = customer
          ? await Payment.findOne({ shop: shopId, transaction: transaction._id, partyType: "Customer" }).session(session)
          : null;
        if (customer && amountPaise > 0) {
          if (payment) {
            payment.amountPaise = amountPaise;
            payment.method = nextPaymentMethod;
            payment.status = "Completed";
            await payment.save({ session });
          } else {
            await Payment.create([{
              shop: shopId,
              transaction: transaction._id,
              partyType: "Customer",
              party: customer._id,
              amountPaise,
              method: nextPaymentMethod,
              createdBy: actorId,
            }], { session });
          }
        } else if (payment) {
          payment.status = "Reversed";
          await payment.save({ session });
        }
        transaction.amountPaidPaise = amountPaise;
      } else if (transaction.type === "Purchase") {
        if (amountChanged) {
          if (transaction.returnedPaise > 0) {
            throw Object.assign(new Error("The payment amount cannot be edited after a return has been recorded."), { statusCode: 409 });
          }
          if (amountPaise > transaction.amountPaise) {
            throw Object.assign(new Error("The payment amount cannot exceed the purchase total."), { statusCode: 422 });
          }
          const supplier = await Supplier.findOne({ _id: transaction.supplier, shop: shopId }).session(session);
          if (!supplier) throw Object.assign(new Error("The supplier for this purchase could not be found."), { statusCode: 404 });
          const nextOutstandingPaise = supplier.outstandingPaise + currentAmountPaise - amountPaise;
          if (nextOutstandingPaise < 0) {
            throw Object.assign(new Error("The supplier balance is too low to increase this payment amount."), { statusCode: 422 });
          }
          supplier.outstandingPaise = nextOutstandingPaise;
          await supplier.save({ session });
          transaction.amountPaidPaise = amountPaise;
        }
      } else if (transaction.type === "Payment Received") {
        const customer = await Customer.findOne({ _id: transaction.customer, shop: shopId }).session(session);
        if (!customer) throw Object.assign(new Error("The customer for this payment could not be found."), { statusCode: 404 });
        const payment = await Payment.findOne({
          shop: shopId,
          transaction: transaction._id,
          partyType: "Customer",
          party: customer._id,
          status: "Completed",
        }).session(session);
        if (!payment) throw Object.assign(new Error("The linked payment record could not be found."), { statusCode: 409 });
        if (amountChanged) {
          const nextOutstandingPaise = customer.outstandingPaise + currentAmountPaise - amountPaise;
          if (nextOutstandingPaise < 0) {
            throw Object.assign(new Error("The customer balance is too low to increase this payment amount."), { statusCode: 422 });
          }
          if (customer.creditLimitPaise > 0 && nextOutstandingPaise > customer.creditLimitPaise) {
            throw Object.assign(new Error("This change would exceed the customer's credit limit."), { statusCode: 422 });
          }
          const allocations = (payment.allocations || []).map((allocation) => ({
            invoice: allocation.invoice,
            amountPaise: allocation.amountPaise,
          }));
          const allocatedPaise = allocations.reduce((total, allocation) => total + allocation.amountPaise, 0);
          if (allocatedPaise > currentAmountPaise) {
            throw Object.assign(new Error("The linked invoice allocations are inconsistent with this payment."), { statusCode: 409 });
          }
          if (amountPaise < currentAmountPaise) {
            let remainingReductionPaise = currentAmountPaise - amountPaise;
            for (let index = allocations.length - 1; index >= 0 && remainingReductionPaise > 0; index -= 1) {
              const allocation = allocations[index];
              const reductionPaise = Math.min(allocation.amountPaise, remainingReductionPaise);
              const invoice = await Invoice.findOne({ _id: allocation.invoice, shop: shopId }).session(session);
              if (!invoice) throw Object.assign(new Error("An invoice allocated to this payment could not be found."), { statusCode: 404 });
              if (invoice.amountPaidPaise < reductionPaise) {
                throw Object.assign(new Error("This payment cannot be reduced because its invoice allocation has changed."), { statusCode: 409 });
              }
              invoice.amountPaidPaise -= reductionPaise;
              refreshInvoiceStatus(invoice);
              await invoice.save({ session });
              allocation.amountPaise -= reductionPaise;
              remainingReductionPaise -= reductionPaise;
            }
            if (remainingReductionPaise > currentAmountPaise - allocatedPaise) {
              throw Object.assign(new Error("The payment amount cannot be reduced below its current invoice allocations."), { statusCode: 409 });
            }
          } else {
            let remainingIncreasePaise = amountPaise - currentAmountPaise;
            const openInvoices = await Invoice.find({
              shop: shopId,
              customer: customer._id,
              status: { $in: ["Unpaid", "Partial", "Partially Returned"] },
            }).sort({ invoiceDate: 1, createdAt: 1 }).session(session);
            for (const invoice of openInvoices) {
              if (remainingIncreasePaise <= 0) break;
              const duePaise = invoice.totalPaise - (invoice.returnedPaise || 0) - invoice.amountPaidPaise;
              const allocationPaise = Math.min(Math.max(duePaise, 0), remainingIncreasePaise);
              if (allocationPaise <= 0) continue;
              invoice.amountPaidPaise += allocationPaise;
              refreshInvoiceStatus(invoice);
              await invoice.save({ session });
              const existingAllocation = allocations.find((allocation) => String(allocation.invoice) === String(invoice._id));
              if (existingAllocation) existingAllocation.amountPaise += allocationPaise;
              else allocations.push({ invoice: invoice._id, amountPaise: allocationPaise });
              remainingIncreasePaise -= allocationPaise;
            }
          }
          customer.outstandingPaise = nextOutstandingPaise;
          await customer.save({ session });
          payment.amountPaise = amountPaise;
          payment.allocations = allocations.filter((allocation) => allocation.amountPaise > 0);
          transaction.amountPaise = amountPaise;
          transaction.amountPaidPaise = amountPaise;
        }
        payment.method = paymentMethod;
        await payment.save({ session });
      } else if (transaction.type === "Supplier Payment") {
        const supplier = await Supplier.findOne({ _id: transaction.supplier, shop: shopId }).session(session);
        if (!supplier) throw Object.assign(new Error("The supplier for this payment could not be found."), { statusCode: 404 });
        const payment = await Payment.findOne({
          shop: shopId,
          transaction: transaction._id,
          partyType: "Supplier",
          party: supplier._id,
          status: "Completed",
        }).session(session);
        if (!payment) throw Object.assign(new Error("The linked payment record could not be found."), { statusCode: 409 });
        if (amountChanged) {
          const nextOutstandingPaise = supplier.outstandingPaise + currentAmountPaise - amountPaise;
          if (nextOutstandingPaise < 0) {
            throw Object.assign(new Error("The supplier balance is too low to increase this payment amount."), { statusCode: 422 });
          }
          supplier.outstandingPaise = nextOutstandingPaise;
          await supplier.save({ session });
          payment.amountPaise = amountPaise;
          transaction.amountPaise = amountPaise;
          transaction.amountPaidPaise = amountPaise;
        }
        payment.method = paymentMethod;
        await payment.save({ session });
      } else if (transaction.type === "Expense") {
        const expense = await Expense.findOne({ shop: shopId, transaction: transaction._id }).session(session);
        if (!expense) throw Object.assign(new Error("The expense record for this cashbook entry could not be found."), { statusCode: 404 });
        if (amountChanged) {
          transaction.amountPaise = amountPaise;
          transaction.amountPaidPaise = amountPaise;
          expense.amountPaise = amountPaise;
        }
        expense.paymentMethod = paymentMethod;
        expense.expenseDate = new Date(transactionDate);
        expense.description = description;
        await expense.save({ session });
      }
      transaction.transactionDate = new Date(transactionDate);
      transaction.description = description;
      transaction.paymentMethod = nextPaymentMethod;
      await transaction.save({ session });
      if (transaction.type === "Cash Sale") {
        await Invoice.updateOne(
          { shop: shopId, transaction: transaction._id },
          { $set: { invoiceDate: transaction.transactionDate } },
          { session },
        );
      }
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "CASHBOOK_ENTRY_UPDATED",
        entityType: "Transaction",
        entityId: transaction._id,
        before,
        after: {
          transactionDate: transaction.transactionDate,
          description,
          amountPaise: transaction.amountPaise,
          amountPaidPaise: transaction.amountPaidPaise,
          paymentMethod: transaction.paymentMethod,
        },
        ipAddress,
      });
      updated = transaction;
    });
    return updated;
  } finally {
    await session.endSession();
  }
}

export async function updateTransactionMetadata({ shopId, actorId, transactionId, transactionDate, description, items, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let updated;
    await session.withTransaction(async () => {
      const transaction = await Transaction.findOne({ _id: transactionId, shop: shopId }).session(session);
      if (!transaction) throw Object.assign(new Error("Transaction not found in this shop."), { statusCode: 404 });
      if (transaction.status !== "Completed") {
        throw Object.assign(new Error("Only completed transactions can be edited."), { statusCode: 409 });
      }
      const before = {
        transactionDate: transaction.transactionDate,
        description: transaction.description,
        amountPaise: transaction.amountPaise,
        items: items ? transaction.items : undefined,
      };
      if (items) await updateBillItems({ transaction, shopId, actorId, items, session });
      transaction.transactionDate = new Date(transactionDate);
      transaction.description = description;
      await transaction.save({ session });
      if (transaction.type === "Expense") {
        await Expense.updateOne(
          { shop: shopId, transaction: transaction._id },
          { $set: { expenseDate: transaction.transactionDate, description } },
          { session },
        );
      }
      if (transaction.type === "Cash Sale") {
        await Invoice.updateOne(
          { shop: shopId, transaction: transaction._id },
          { $set: { invoiceDate: transaction.transactionDate } },
          { session },
        );
      }
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "TRANSACTION_METADATA_UPDATED",
        entityType: "Transaction",
        entityId: transaction._id,
        before,
        after: {
          transactionDate: transaction.transactionDate,
          description,
          ...(items ? { amountPaise: transaction.amountPaise, items: transaction.items } : {}),
        },
        ipAddress,
      });
      updated = transaction;
    });
    return updated;
  } finally {
    await session.endSession();
  }
}

export async function reverseTransaction({ shopId, actorId, transactionId, ipAddress }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const original = await Transaction.findOne({ _id: transactionId, shop: shopId }).session(session);
      if (!original) throw Object.assign(new Error("Transaction not found in this shop."), { statusCode: 404 });
      if (original.status === "Reversed") throw Object.assign(new Error("Transaction is already reversed."), { statusCode: 409 });
      if (["Cash Sale", "Purchase"].includes(original.type)) {
        const activeReturn = await Transaction.exists({
          shop: shopId,
          returnOf: original._id,
          status: "Completed",
        }).session(session);
        if (activeReturn) {
          throw Object.assign(new Error("Reverse all item returns before reversing the original sale or purchase."), { statusCode: 422 });
        }
      }
      if (original.customer) {
        const customer = await Customer.findOne({ _id: original.customer, shop: shopId }).session(session);
        if (customer) {
          if (original.type === "Credit Given" && customer.outstandingPaise < original.amountPaise) {
            throw Object.assign(new Error("Cannot reverse this credit while later payments are applied. Reverse those payments first."), { statusCode: 422 });
          }
          if (original.type === "Credit Given") customer.outstandingPaise -= original.amountPaise;
          if (original.type === "Payment Received") customer.outstandingPaise += original.amountPaise;
          if (original.type === "Sales Return") customer.outstandingPaise += original.balanceAdjustmentPaise || 0;
          if (original.type === "Cash Sale") {
            const creditPaise = original.amountPaise - (original.amountPaidPaise || 0);
            if (customer.outstandingPaise < creditPaise) {
              throw Object.assign(new Error("Cannot reverse this sale while later payments are applied. Reverse those payments first."), { statusCode: 422 });
            }
            customer.outstandingPaise -= creditPaise;
          }
          await customer.save({ session });
        }
      }
      if (original.type === "Payment Received") {
        const payments = await Payment.find({
          shop: shopId,
          transaction: original._id,
          status: "Completed",
        }).session(session);
        for (const payment of payments) {
          for (const allocation of payment.allocations || []) {
            const invoice = await Invoice.findOne({
              _id: allocation.invoice,
              shop: shopId,
              status: { $ne: "Reversed" },
            }).session(session);
            if (!invoice || invoice.amountPaidPaise < allocation.amountPaise) {
              throw Object.assign(new Error("Cannot reverse this receipt because an allocated invoice has changed."), { statusCode: 422 });
            }
            invoice.amountPaidPaise -= allocation.amountPaise;
            refreshInvoiceStatus(invoice);
            await invoice.save({ session });
          }
        }
      }
      if (original.type === "Business Receipt") {
        const operation = await BusinessOperation.findOne({
          shop: shopId,
          cashTransaction: original._id,
        }).session(session);
        if (operation) {
          operation.paidPaise = 0;
          operation.cashTransaction = null;
          await operation.save({ session });
        }
      }
      if (original.type === "Sales Return") {
        const invoice = await Invoice.findOne({
          shop: shopId,
          transaction: original.returnOf,
          status: { $ne: "Reversed" },
        }).session(session);
        if (!invoice) throw Object.assign(new Error("Cannot reverse this return because its invoice is unavailable."), { statusCode: 422 });
        for (const item of original.items) {
          const invoiceItem = invoice.items[item.lineIndex];
          if (!invoiceItem ||
            (invoiceItem.returnedQuantity || 0) < item.quantity ||
            (invoiceItem.returnedPaise || 0) < item.lineTotalPaise) {
            throw Object.assign(new Error("Cannot reverse this return because the invoice return totals have changed."), { statusCode: 422 });
          }
          invoiceItem.returnedQuantity -= item.quantity;
          invoiceItem.returnedPaise -= item.lineTotalPaise;
          invoiceItem.returnedGstPaise -= item.gstPaise || 0;
        }
        invoice.returnedPaise -= original.amountPaise;
        invoice.returnedGstPaise -= original.gstPaise || 0;
        invoice.amountPaidPaise += original.amountPaidPaise || 0;
        refreshInvoiceStatus(invoice);
        await invoice.save({ session });
        const sale = await Transaction.findOne({
          _id: original.returnOf,
          shop: shopId,
          type: "Cash Sale",
        }).session(session);
        if (!sale || (sale.returnedPaise || 0) < original.amountPaise) {
          throw Object.assign(new Error("Cannot reverse this return because the sale totals have changed."), { statusCode: 422 });
        }
        sale.returnedPaise -= original.amountPaise;
        await sale.save({ session });
      }
      if (original.supplier) {
        const supplier = await Supplier.findOne({ _id: original.supplier, shop: shopId }).session(session);
        if (supplier) {
          if (original.type === "Purchase") {
            const creditPaise = original.amountPaise - (original.amountPaidPaise || 0);
            if (supplier.outstandingPaise < creditPaise) {
              throw Object.assign(new Error("Cannot reverse this purchase while later payments are applied. Reverse those payments first."), { statusCode: 422 });
            }
            supplier.outstandingPaise -= creditPaise;
          }
          if (original.type === "Supplier Payment") supplier.outstandingPaise += original.amountPaise;
          if (original.type === "Purchase Return") supplier.outstandingPaise += original.balanceAdjustmentPaise || 0;
          await supplier.save({ session });
        }
      }
      if (["Cash Sale", "Purchase", "Sales Return", "Purchase Return"].includes(original.type)) {
        const movements = await StockMovement.find({ shop: shopId, transaction: original._id }).session(session);
        if (original.type === "Purchase Return") {
          const purchase = await Transaction.findOne({
            _id: original.returnOf,
            shop: shopId,
            type: "Purchase",
          }).session(session);
          if (!purchase || (purchase.returnedPaise || 0) < original.amountPaise) {
            throw Object.assign(new Error("Cannot reverse this return because the purchase totals have changed."), { statusCode: 422 });
          }
          purchase.returnedPaise -= original.amountPaise;
          await purchase.save({ session });
        }
        for (const movement of movements) {
          const product = await Product.findOne({ _id: movement.product, shop: shopId }).session(session);
          if (!product) continue;
          if (original.type === "Cash Sale") product.stock += Math.abs(movement.quantity);
          if (original.type === "Purchase") {
            if (product.stock + 1e-9 < Math.abs(movement.quantity)) {
              throw Object.assign(new Error(`Cannot reverse this purchase because ${product.name} stock has since been sold.`), { statusCode: 422 });
            }
            product.stock = Math.max(0, product.stock - Math.abs(movement.quantity));
          }
          if (original.type === "Sales Return") {
            if (product.stock + 1e-9 < Math.abs(movement.quantity)) {
              throw Object.assign(new Error(`Cannot reverse this return because ${product.name} stock has since been sold.`), { statusCode: 422 });
            }
            product.stock = Math.max(0, product.stock - Math.abs(movement.quantity));
          }
          if (original.type === "Purchase Return") {
            product.stock += Math.abs(movement.quantity);
            const purchaseMovement = await StockMovement.findOne({
              shop: shopId,
              transaction: original.returnOf,
              product: product._id,
              type: "Purchase",
            }).session(session);
            const returnedQuantity = original.items
              .filter((item) => String(item.product) === String(product._id))
              .reduce((total, item) => total + item.quantity, 0);
            if (!purchaseMovement || purchaseMovement.returnedQuantity < returnedQuantity) {
              throw Object.assign(new Error("Cannot reverse this return because the purchase quantities have changed."), { statusCode: 422 });
            }
            purchaseMovement.returnedQuantity -= returnedQuantity;
            await purchaseMovement.save({ session });
          }
          await product.save({ session });
          let reversalQuantity;
          if (original.type === "Cash Sale" || original.type === "Purchase Return") reversalQuantity = Math.abs(movement.quantity);
          else reversalQuantity = -Math.abs(movement.quantity);
          await StockMovement.create([{
            shop: shopId,
            product: product._id,
            transaction: original._id,
            type: "Reversal",
            quantity: reversalQuantity,
            balanceAfter: product.stock,
            productName: movement.productName,
            unitCostPaise: movement.unitCostPaise,
            reason: `Reversal of ${original.reference}`,
            createdBy: actorId,
          }], { session });
        }
      }
      original.status = "Reversed";
      await original.save({ session });
      await Payment.updateMany({ shop: shopId, transaction: original._id }, { $set: { status: "Reversed" } }, { session });
      await Invoice.updateOne({ shop: shopId, transaction: original._id }, { $set: { status: "Reversed" } }, { session });
      const [reversal] = await Transaction.create([{
        shop: shopId,
        reference: await nextReference("VCH", Transaction),
        type: "Reversal",
        customer: original.customer,
        supplier: original.supplier,
        amountPaise: original.amountPaise,
        amountPaidPaise: original.amountPaidPaise,
        balanceAdjustmentPaise: original.balanceAdjustmentPaise,
        gstPaise: original.gstPaise,
        paymentMethod: original.paymentMethod,
        description: `Reversal of ${original.reference}`,
        reversalOf: original._id,
        createdBy: actorId,
      }], { session });
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "TRANSACTION_REVERSED",
        entityType: "Transaction",
        entityId: original._id,
        before: { status: "Completed" },
        after: { status: "Reversed", reversalId: reversal._id },
        ipAddress,
      });
      result = reversal;
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function deleteTransaction({ shopId, actorId, transactionId, ipAddress }) {
  const reversal = await reverseTransaction({ shopId, actorId, transactionId, ipAddress });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const originalId = reversal.reversalOf;
      await Invoice.deleteMany({ shop: shopId, transaction: originalId }).session(session);
      await Payment.deleteMany({ shop: shopId, transaction: originalId }).session(session);
      await StockMovement.deleteMany({ shop: shopId, transaction: originalId }).session(session);
      await Transaction.deleteOne({ _id: reversal._id, shop: shopId }).session(session);
      await Transaction.deleteOne({ _id: originalId, shop: shopId }).session(session);
      await audit(session, {
        shop: shopId,
        actor: actorId,
        action: "TRANSACTION_DELETED",
        entityType: "Transaction",
        entityId: originalId,
        before: { status: "Reversed" },
        after: { status: "Deleted" },
        ipAddress,
      });
    });
    return { deletedId: transactionId };
  } finally {
    await session.endSession();
  }
}