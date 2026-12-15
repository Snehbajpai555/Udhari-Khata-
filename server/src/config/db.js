import mongoose from "mongoose";
import { ensureTransactionIndexes } from "../utils/ensureTransactionIndexes.js";
import { ensureVoucherIndexes } from "../utils/ensureVoucherIndexes.js";

const connectDB = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI environment variable is required.");
  }

  await mongoose.connect(mongoUri);
  try { await mongoose.connection.db.createCollection("transactions"); } catch(e) {}
  try { await mongoose.connection.db.createCollection("vouchers"); } catch(e) {}
  try { await ensureTransactionIndexes(); } catch(e) { console.log("skip transaction index:", e.message); }
  try { await ensureVoucherIndexes(); } catch(e) { console.log("skip voucher index:", e.message); }
  console.log("MongoDB connected successfully.");
};

export default connectDB;
