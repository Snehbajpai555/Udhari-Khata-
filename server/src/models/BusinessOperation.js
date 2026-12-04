import mongoose from "mongoose";
import { BUSINESS_TYPES } from "../config/businessTypes.js";

const businessOperationSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true, index: true },
  businessType: { type: String, enum: BUSINESS_TYPES, required: true },
  operationType: {
    type: String,
    enum: ["warehouse", "production", "service-job", "affiliate-order", "supply", "project", "resource"],
    required: true,
  },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  reference: { type: String, trim: true, maxlength: 80, default: "" },
  partyName: { type: String, trim: true, maxlength: 120, default: "" },
  location: { type: String, trim: true, maxlength: 200, default: "" },
  category: { type: String, trim: true, maxlength: 80, default: "" },
  productName: { type: String, trim: true, maxlength: 120, default: "" },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
  quantity: { type: Number, min: 0, default: 0 },
  unit: { type: String, trim: true, maxlength: 30, default: "" },
  materialName: { type: String, trim: true, maxlength: 120, default: "" },
  materialProductId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
  materialQuantity: { type: Number, min: 0, default: 0 },
  materialUnit: { type: String, trim: true, maxlength: 30, default: "" },
  amountPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  paidPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  commissionPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  dueDate: { type: Date, default: null },
  transactionDate: { type: Date, default: Date.now },
  paymentMethod: { type: String, enum: ["Cash", "UPI", "Bank", "Cheque"], default: "Cash" },
  cashTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", default: null },
  stockPosting: {
    type: [{
      product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
      quantity: { type: Number, required: true },
    }],
    default: [],
  },
  status: { type: String, required: true },
  notes: { type: String, trim: true, maxlength: 1000, default: "" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

businessOperationSchema.index({ shop: 1, operationType: 1, updatedAt: -1 });

export default mongoose.model("BusinessOperation", businessOperationSchema);
