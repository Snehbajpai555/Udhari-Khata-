import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import mongoose from "mongoose";
import authRouter from "./routes/Auth.routes.js";
import shopRouter from "./routes/Shop.routes.js";
import customerRouter from "./routes/Customer.routes.js";
import transactionRouter from "./routes/Transaction.routes.js";
import productRouter from "./routes/Product.routes.js";
import supplierRouter from "./routes/Supplier.routes.js";
import invoiceRouter from "./routes/Invoice.routes.js";
import cashbookRouter from "./routes/Cashbook.routes.js";
import reportRouter from "./routes/Report.routes.js";
import voucherRouter from "./routes/Voucher.routes.js";
import businessOperationRouter from "./routes/BusinessOperation.routes.js";
import superAdminRouter from "./routes/SuperAdmin.routes.js";
import plansRouter from "./routes/Plans.routes.js";

dotenv.config();

const app = express();

const allowedOrigins = [
  process.env.FRONTEND_URL || "http://localhost:5173",
  process.env.ADMIN_PORTAL_URL || "http://localhost:5174",
];
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    database:
      mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});
app.use("/auth", authRouter);
app.use("/api/shops", shopRouter);
app.use("/api/customers", customerRouter);
app.use("/api/transactions", transactionRouter);
app.use("/api/products", productRouter);
app.use("/api/suppliers", supplierRouter);
app.use("/api/invoices", invoiceRouter);
app.use("/api/cashbook", cashbookRouter);
app.use("/api/reports", reportRouter);
app.use("/api/vouchers", voucherRouter);
app.use("/api/business-operations", businessOperationRouter);
app.use("/api/plans", plansRouter);
app.use("/api/super-admin", superAdminRouter);

app.use((req, res) => {
  return res
    .status(404)
    .json({ success: false, message: "API endpoint not found." });
});

app.use((error, req, res, next) => {
  console.error(error);
  if (error?.name === "ValidationError") {
    return res
      .status(400)
      .json({ success: false, message: "The submitted data is invalid." });
  }
  if (error?.code === 11000) {
    return res
      .status(409)
      .json({ success: false, message: "A matching record already exists." });
  }
  return res
    .status(500)
    .json({ success: false, message: "Internal server error." });
});

export default app;
