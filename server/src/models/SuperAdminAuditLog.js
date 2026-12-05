import mongoose from "mongoose";

const superAdminAuditLogSchema = new mongoose.Schema({
  actorEmail: { type: String, required: true, trim: true, lowercase: true },
  action: { type: String, required: true },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", required: true },
  companyName: { type: String, required: true, trim: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

superAdminAuditLogSchema.index({ createdAt: -1 });
superAdminAuditLogSchema.index({ companyId: 1, createdAt: -1 });

export default mongoose.model("SuperAdminAuditLog", superAdminAuditLogSchema);
