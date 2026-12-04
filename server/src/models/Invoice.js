import mongoose from "mongoose";

const invoiceItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  name: { type: String, trim: true, default: "" },
  quantity: { type: Number, required: true, min: Number.EPSILON },
  unit: { type: String, default: "piece" },
  unitPricePaise: { type: Number, required: true, min: 0 },
  gstPercent: { type: Number, min: 0, max: 100, default: 0 },
  taxablePaise: { type: Number, min: 0, default: 0 },
  gstPaise: { type: Number, min: 0, default: 0 },
  lineTotalPaise: { type: Number, required: true, min: 0 },
  returnedQuantity: { type: Number, min: 0, default: 0 },
  returnedPaise: { type: Number, min: 0, default: 0 },
  returnedGstPaise: { type: Number, min: 0, default: 0 },
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", required: true },
  reference: { type: String, required: true },
  invoiceDate: { type: Date, default: Date.now },
  items: { type: [invoiceItemSchema], required: true },
  subtotalPaise: { type: Number, required: true, min: 0 },
  discountPaise: { type: Number, default: 0, min: 0 },
  gstPaise: { type: Number, min: 0, default: 0 },
  totalPaise: { type: Number, required: true, min: 0 },
  amountPaidPaise: { type: Number, default: 0, min: 0 },
  returnedPaise: { type: Number, default: 0, min: 0 },
  returnedGstPaise: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ["Paid", "Partial", "Unpaid", "Returned", "Partially Returned", "Reversed"], default: "Unpaid" },
  paymentMethod: { type: String, enum: ["Cash", "UPI", "Bank", "Cheque", "Credit"], default: "Cash" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

invoiceSchema.index({ shop: 1, reference: 1 }, { unique: true });
invoiceSchema.index({ shop: 1, createdAt: -1 });

export default mongoose.model("Invoice", invoiceSchema);
