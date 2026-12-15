import mongoose from "mongoose";

const adminAnnouncementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 10000 },
    audience: { type: String, enum: ["All users", "Business owners"], default: "All users" },
    status: { type: String, enum: ["Draft", "Published"], default: "Draft" },
    publishedAt: { type: Date, default: null },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

adminAnnouncementSchema.index({ status: 1, publishedAt: -1 });

export default mongoose.model("AdminAnnouncement", adminAnnouncementSchema);
