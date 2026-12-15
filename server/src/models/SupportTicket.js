import mongoose from "mongoose";

const replySchema = new mongoose.Schema(
  {
    authorEmail: { type: String, required: true, trim: true, lowercase: true },
    message: { type: String, required: true, trim: true, maxlength: 5000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const supportTicketSchema = new mongoose.Schema(
  {
    ticketId: { type: String, required: true, unique: true, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 10000 },
    priority: { type: String, enum: ["Low", "Medium", "High", "Urgent"], default: "Medium" },
    status: { type: String, enum: ["Pending", "In Progress", "Resolved"], default: "Pending" },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: "Shop", default: null },
    contactName: { type: String, trim: true, maxlength: 120, default: "" },
    contactEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    contactPhone: { type: String, trim: true, maxlength: 30, default: "" },
    replies: { type: [replySchema], default: [] },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

supportTicketSchema.index({ status: 1, priority: 1, createdAt: -1 });
supportTicketSchema.index({ ticketId: 1 }, { unique: true });

export default mongoose.model("SupportTicket", supportTicketSchema);
