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
      enum: ["Super Admin", "Finance Manager", "Marketing Manager", "Sales Executive", "Customer Relationship Manager", "Support Executive"],
    },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "SuperAdminDepartment", default: null },
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

superAdminTeamMemberSchema.index({ email: 1 }, { unique: true });

export default mongoose.model("SuperAdminTeamMember", superAdminTeamMemberSchema);
