import mongoose from "mongoose";

const platformPaymentSchema = new mongoose.Schema(
  {
    transactionId: { type: String, required: true, trim: true, maxlength: 120, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true, index: true },
    amountPaise: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
    method: { type: String, enum: ["Cash", "UPI", "Bank", "Card", "Other"], required: true },
    status: { type: String, enum: ["Successful", "Pending", "Failed"], required: true },
    paidAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    source: { type: String, enum: ["Manual"], default: "Manual" },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

platformPaymentSchema.index({ status: 1, paidAt: -1 });

export default mongoose.model("PlatformPayment", platformPaymentSchema);
