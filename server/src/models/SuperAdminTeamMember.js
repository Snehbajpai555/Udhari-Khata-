import mongoose from "mongoose";

const superAdminTeamMemberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    password: { type: String, required: true, select: false },
    role: {
      type: String,
      required: true,
      enum: ["Super Admin", "Finance Manager", "Marketing Manager", "Affiliate Marketer", "Sales Executive", "Customer Relationship Manager", "Support Executive"],
    },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "SuperAdminDepartment", default: null },
    referralCode: { type: String, trim: true, uppercase: true, default: undefined },
    commissionType: { type: String, enum: ["percentage", "fixed"], default: "percentage" },
    commissionRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    commissionAmountPaise: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

superAdminTeamMemberSchema.index({ email: 1 }, { unique: true });
superAdminTeamMemberSchema.index(
  { referralCode: 1 },
  { unique: true, partialFilterExpression: { referralCode: { $type: "string" } } },
);

export default mongoose.model("SuperAdminTeamMember", superAdminTeamMemberSchema);
