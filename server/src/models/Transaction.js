import mongoose from "mongoose";

const transactionItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  name: { type: String, trim: true, default: "" },
  quantity: { type: Number, required: true, min: Number.EPSILON },
  unit: { type: String, default: "piece" },
  lineIndex: { type: Number, min: 0, default: null },
  unitPricePaise: { type: Number, required: true, min: 0 },
  gstPercent: { type: Number, min: 0, max: 100, default: 0 },
  gstPaise: { type: Number, min: 0, default: 0 },
  lineTotalPaise: { type: Number, required: true, min: 0 },
  unitCostPaise: { type: Number, min: 0, default: null },
}, { _id: false });

const transactionSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true, index: true },
  reference: { type: String, required: true, unique: true },
  idempotencyKey: { type: String, default: null },
  type: {
    type: String,
    required: true,
    enum: ["Credit Given", "Payment Received", "Business Receipt", "Cash Sale", "Expense", "Purchase", "Supplier Payment", "Sales Return", "Purchase Return", "Reversal"],
  },
  transactionDate: { type: Date, required: true, default: Date.now },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier", default: null },
  supplierName: { type: String, trim: true, default: "" },
  returnOf: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", default: null },
  items: { type: [transactionItemSchema], default: [] },
  amountPaise: { type: Number, required: true, min: 0 },
  amountPaidPaise: { type: Number, default: 0, min: 0 },
  returnedPaise: { type: Number, default: 0, min: 0 },
  balanceAdjustmentPaise: { type: Number, default: 0, min: 0 },
  gstPaise: { type: Number, default: 0, min: 0 },
  paymentMethod: { type: String, enum: ["Cash", "UPI", "Bank", "Cheque", "Credit"], default: "Cash" },
  description: { type: String, trim: true, default: "" },
  status: { type: String, enum: ["Completed", "Reversed"], default: "Completed" },
  reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", default: null },
  businessOperation: { type: mongoose.Schema.Types.ObjectId, ref: "BusinessOperation", default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

transactionSchema.index({ shop: 1, transactionDate: -1 });
transactionSchema.index(
  { shop: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "shop_1_idempotencyKey_1",
  },
);
transactionSchema.set("autoIndex", false);

export default mongoose.model("Transaction", transactionSchema);
