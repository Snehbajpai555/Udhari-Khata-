import mongoose from "mongoose";

const adminActivityLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "SuperAdminTeamMember", default: null },
    actorEmail: { type: String, required: true, trim: true, lowercase: true },
    action: { type: String, required: true, trim: true, maxlength: 100 },
    resource: { type: String, required: true, trim: true, maxlength: 80 },
    resourceId: { type: String, default: "" },
    details: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

adminActivityLogSchema.index({ createdAt: -1 });
adminActivityLogSchema.index({ resource: 1, resourceId: 1, createdAt: -1 });

export default mongoose.model("AdminActivityLog", adminActivityLogSchema);
