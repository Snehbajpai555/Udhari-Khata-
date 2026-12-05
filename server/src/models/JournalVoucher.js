import mongoose from "mongoose";

const journalVoucherSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true, index: true },
  reference: { type: String, required: true },
  voucherDate: { type: Date, required: true, default: Date.now },
  voucherType: { type: String, enum: ["Sale", "Purchase"], required: true },
  partyType: { type: String, enum: ["Debtor", "Creditor"], required: true },
  partyId: { type: mongoose.Schema.Types.ObjectId, required: true },
  partyName: { type: String, required: true, trim: true },
  amountPaise: { type: Number, required: true, min: 1 },
  narration: { type: String, trim: true, maxlength: 500, default: "" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

journalVoucherSchema.index({ shop: 1, reference: 1 }, { unique: true });
journalVoucherSchema.index({ shop: 1, voucherDate: -1 });

export default mongoose.model("JournalVoucher", journalVoucherSchema);
