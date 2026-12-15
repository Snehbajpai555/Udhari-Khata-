import mongoose from "mongoose";

const superAdminDepartmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    nameKey: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    active: { type: Boolean, default: true },
    createdByEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

superAdminDepartmentSchema.pre("validate", function setNameKey() {
  if (this.name) this.nameKey = this.name.toLocaleLowerCase("en-US");
});
superAdminDepartmentSchema.index({ nameKey: 1 }, { unique: true });

export default mongoose.model("SuperAdminDepartment", superAdminDepartmentSchema);
