import express from "express";
import { z } from "zod";
import Shop from "../models/Shop.js";
import { requireAuth, requireShop, requireRole, requirePermission } from "../middlewares/auth.js";
import { createShop, listShops, switchShop } from "../controllers/Shop.js";
import { BUSINESS_TYPES } from "../config/businessTypes.js";

const router = express.Router();

router.use(requireAuth);
router.get("/", listShops);
router.get("/current", requireShop, requirePermission("settings"), requireRole("Owner"), async (req, res, next) => {
  try {
    const shop = await Shop.findOne({ _id: req.shopId, owner: req.userId }).lean();
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found." });
    return res.json({ success: true, data: shop });
  } catch (error) {
    return next(error);
  }
});
router.patch("/current", requireShop, requirePermission("settings"), requireRole("Owner"), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(120),
    businessType: z.enum(BUSINESS_TYPES),
    phone: z.string().trim().max(20).optional().default(""),
    email: z.string().trim().email().optional().or(z.literal("")),
    address: z.string().trim().max(300).optional().default(""),
    openingBalancePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid shop settings.", errors: parsed.error.flatten() });
  try {
    const shop = await Shop.findOneAndUpdate(
      { _id: req.shopId, owner: req.userId },
      { $set: parsed.data },
      { returnDocument: "after", runValidators: true },
    );
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found." });
    return res.json({ success: true, data: shop });
  } catch (error) {
    return next(error);
  }
});
router.post("/", requireShop, requirePermission("settings"), requireRole("Owner"), createShop);
router.post("/:shopId/switch", switchShop);

export default router;
