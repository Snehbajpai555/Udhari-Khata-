import mongoose from "mongoose";
import { BUSINESS_TYPES } from "../config/businessTypes.js";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    businessName: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      select: false,
    },

    role: {
      type: String,
      required: true,
      enum: BUSINESS_TYPES,
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    accountStatus: {
      type: String,
      enum: ["Active", "Blocked"],
      default: "Active",
    },
    blockedAt: { type: Date, default: null },
    blockedReason: { type: String, trim: true, maxlength: 500, default: "" },
    lastLoginAt: { type: Date, default: null },
    referredByAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SuperAdminTeamMember",
      default: null,
      index: true,
    },
    referralCode: { type: String, trim: true, uppercase: true, default: "" },
    referredAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

const User = mongoose.model("User", userSchema);

export default User;
