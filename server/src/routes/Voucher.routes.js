import express from "express";
import mongoose from "mongoose";
import { z } from "zod";
import Customer from "../models/Customer.js";
import JournalVoucher from "../models/JournalVoucher.js";
import Supplier from "../models/Supplier.js";
import { requireAuth, requireShop, requirePermission, requireRole } from "../middlewares/auth.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("transactions"));

router.get("/", async (req, res, next) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const filter = { shop: req.shopId };
    const [data, total] = await Promise.all([
      JournalVoucher.find(filter)
        .sort({ voucherDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      JournalVoucher.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/", requireRole("Owner", "Manager", "Staff"), async (req, res, next) => {
  const parsed = z.object({
    reference: z.string().trim().min(1).max(80),
    voucherDate: z.string().datetime({ offset: true }),
    voucherType: z.enum(["Sale", "Purchase"]),
    partyType: z.enum(["Debtor", "Creditor"]),
    partyId: z.string().refine(mongoose.isValidObjectId),
    amountPaise: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    narration: z.string().trim().max(500).optional().default(""),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a voucher number, date, sale or purchase type, a party, and a positive amount." });
  }
  try {
    const duplicate = await JournalVoucher.exists({ shop: req.shopId, reference: parsed.data.reference });
    if (duplicate) {
      return res.status(409).json({ success: false, message: "This voucher number is already in use." });
    }
    const PartyModel = parsed.data.partyType === "Debtor" ? Customer : Supplier;
    const party = await PartyModel.findOne({
      _id: parsed.data.partyId,
      shop: req.shopId,
      active: true,
    }).select("name").lean();
    if (!party) {
      return res.status(400).json({ success: false, message: "Select an active customer or supplier belonging to this shop." });
    }
    const voucher = await JournalVoucher.create({
      shop: req.shopId,
      reference: parsed.data.reference,
      voucherDate: new Date(parsed.data.voucherDate),
      voucherType: parsed.data.voucherType,
      partyType: parsed.data.partyType,
      partyId: party._id,
      partyName: party.name,
      amountPaise: parsed.data.amountPaise,
      narration: parsed.data.narration,
      createdBy: req.userId,
    });
    return res.status(201).json({ success: true, data: voucher });
  } catch (error) {
    return next(error);
  }
});

export default router;
