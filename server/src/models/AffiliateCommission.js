import mongoose from "mongoose";

const affiliateCommissionSchema = new mongoose.Schema(
  {
    affiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SuperAdminTeamMember",
      required: true,
      index: true,
    },
    referredUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    platformPayment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlatformPayment",
      required: true,
      unique: true,
    },
    amountPaise: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
    commissionType: { type: String, enum: ["percentage", "fixed"], required: true },
    commissionRateBps: { type: Number, min: 0, max: 10000, default: null },
    commissionAmountPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: null },
    paymentAmountPaise: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
    status: { type: String, enum: ["Pending", "Paid"], default: "Pending", index: true },
    paidAt: { type: Date, default: null },
    payoutReference: { type: String, trim: true, maxlength: 120, default: "" },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

affiliateCommissionSchema.index({ affiliate: 1, createdAt: -1 });
affiliateCommissionSchema.index({ referredUser: 1, createdAt: -1 });

export default mongoose.model("AffiliateCommission", affiliateCommissionSchema);
