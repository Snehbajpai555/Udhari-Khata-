import mongoose from "mongoose";

const superAdminFollowUpSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "SuperAdminTeamMember", required: true, index: true },
    note: { type: String, required: true, trim: true, maxlength: 2000 },
    dueAt: { type: Date, required: true, index: true },
    status: { type: String, enum: ["Pending", "Completed", "Cancelled"], default: "Pending", index: true },
    completedAt: { type: Date, default: null },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

superAdminFollowUpSchema.index({ dueAt: 1, status: 1 });

export default mongoose.model("SuperAdminFollowUp", superAdminFollowUpSchema);
