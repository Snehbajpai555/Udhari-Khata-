import express from "express";
import mongoose from "mongoose";
import Shop from "../models/Shop.js";
import SubscriptionPlan from "../models/SubscriptionPlan.js";
import { requireAuth, requireRole, requireShop, requirePermission } from "../middlewares/auth.js";

const router = express.Router();

router.use(requireAuth, requireShop, requirePermission("settings"), requireRole("Owner"));

router.get("/", async (req, res, next) => {
  try {
    const [plans, shop] = await Promise.all([
      SubscriptionPlan.find({ active: true }).sort({ pricePaise: 1, name: 1 }).lean(),
      Shop.findById(req.shopId)
        .select("subscriptionPlan subscriptionPlanId subscriptionPricePaise subscriptionDurationDays subscriptionStartedAt subscriptionExpiresAt paymentStatus")
        .lean(),
    ]);
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found." });
    return res.json({
      success: true,
      data: {
        plans,
        current: {
          name: shop.subscriptionPlan || "Free",
          planId: shop.subscriptionPlanId || null,
          pricePaise: shop.subscriptionPricePaise || 0,
          durationDays: shop.subscriptionDurationDays || null,
          startedAt: shop.subscriptionStartedAt || null,
          expiresAt: shop.subscriptionExpiresAt || null,
          paymentStatus: shop.paymentStatus || "Unpaid",
        },
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/:id/enroll", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid subscription plan." });
  }
  try {
    const plan = await SubscriptionPlan.findOne({
      _id: req.params.id,
      active: true,
    }).lean();
    if (!plan) return res.status(404).json({ success: false, message: "This plan is no longer available." });

    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
    const shop = await Shop.findOneAndUpdate(
      { _id: req.shopId, owner: req.userId },
      {
        $set: {
          subscriptionPlan: plan.name,
          subscriptionPlanId: plan._id,
          subscriptionPricePaise: plan.pricePaise,
          subscriptionDurationDays: plan.durationDays,
          subscriptionStartedAt: startedAt,
          subscriptionExpiresAt: expiresAt,
          paymentStatus: plan.pricePaise === 0 ? "Not required" : "Unpaid",
        },
      },
      { returnDocument: "after", runValidators: true },
    ).lean();
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found." });
    return res.json({
      success: true,
      data: {
        name: shop.subscriptionPlan,
        planId: shop.subscriptionPlanId,
        pricePaise: shop.subscriptionPricePaise,
        durationDays: shop.subscriptionDurationDays,
        startedAt: shop.subscriptionStartedAt,
        expiresAt: shop.subscriptionExpiresAt,
        paymentStatus: shop.paymentStatus,
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
