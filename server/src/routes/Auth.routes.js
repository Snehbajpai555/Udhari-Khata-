import express from "express";
import { login } from "../controllers/Login.js";
import { signup } from "../controllers/Signup.js";
import User from "../models/User.js";
import Shop from "../models/Shop.js";
import Staff from "../models/Staff.js";
import { requireAuth } from "../middlewares/auth.js";

const router = express.Router();

router.post("/login", login);

router.post("/signup", signup);

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const [user, shop, membership] = await Promise.all([
      User.findById(req.userId).lean(),
      req.shopId ? Shop.findById(req.shopId).select("name businessType subscriptionPlan subscriptionPlanId subscriptionPricePaise subscriptionDurationDays subscriptionStartedAt subscriptionExpiresAt paymentStatus").lean() : null,
      req.shopId ? Staff.findOne({ shop: req.shopId, user: req.userId, active: true }).lean() : null,
    ]);
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (req.shopId && !membership) {
      return res.status(403).json({ success: false, message: "You no longer have access to this company." });
    }
    return res.json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        businessName: user.businessName,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
      shop: shop ? {
        id: shop._id.toString(),
        name: shop.name,
        businessType: shop.businessType,
        subscriptionPlan: shop.subscriptionPlan,
        subscriptionPlanId: shop.subscriptionPlanId,
        subscriptionPricePaise: shop.subscriptionPricePaise,
        subscriptionDurationDays: shop.subscriptionDurationDays,
        subscriptionStartedAt: shop.subscriptionStartedAt,
        subscriptionExpiresAt: shop.subscriptionExpiresAt,
        paymentStatus: shop.paymentStatus,
        role: membership.role,
        permissions: membership.permissions,
      } : null,
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/logout", requireAuth, (_req, res) => {
  return res.json({ success: true, message: "Logged out successfully." });
});

export default router;
