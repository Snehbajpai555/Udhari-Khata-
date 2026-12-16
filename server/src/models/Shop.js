import mongoose from "mongoose";
import { BUSINESS_TYPES } from "../config/businessTypes.js";

const shopSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    businessType: {
      type: String,
      required: true,
      enum: BUSINESS_TYPES,
    },
    phone: { type: String, trim: true, default: "" },
    email: { type: String, lowercase: true, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    openingCashPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
    openingBankPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
    openingBalancePaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
    currency: { type: String, default: "INR" },
    lastLoginAt: { type: Date, default: null },
    accountStatus: { type: String, enum: ["Active", "Suspended"], default: "Active" },
    archivedAt: { type: Date, default: null },
    statusBeforeArchive: { type: String, enum: ["Active", "Suspended"], default: null },
    subscriptionPlan: { type: String, trim: true, maxlength: 80, default: "Free" },
    subscriptionPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "SubscriptionPlan", default: null },
    subscriptionPricePaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
    subscriptionDurationDays: { type: Number, min: 1, max: 3660, default: null },
    paymentStatus: { type: String, enum: ["Paid", "Unpaid", "Not required"], default: "Unpaid" },
    subscriptionStartedAt: { type: Date, default: null },
    subscriptionExpiresAt: { type: Date, default: null },
  },
  { timestamps: true },
);

shopSchema.index({ owner: 1, name: 1 });
shopSchema.index({ lastLoginAt: -1 });
shopSchema.index({ archivedAt: 1, accountStatus: 1, createdAt: -1 });

export default mongoose.model("Shop", shopSchema);
