import mongoose from "mongoose";

const subscriptionPlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80, unique: true },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    pricePaise: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER },
    durationDays: { type: Number, required: true, min: 1, max: 3660 },
    features: { type: [String], default: [] },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

subscriptionPlanSchema.index({ active: 1, pricePaise: 1 });

export default mongoose.model("SubscriptionPlan", subscriptionPlanSchema);
