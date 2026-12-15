import mongoose from "mongoose";
import Staff from "../models/Staff.js";
import Shop from "../models/Shop.js";
import User from "../models/User.js";
import { verifyAccessToken } from "../utils/tokens.js";

export async function requireAuth(req, res, next) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Authentication required." });
  }

  try {
    const payload = verifyAccessToken(authorization.slice(7));
    if (!mongoose.isValidObjectId(payload.sub)) {
      return res.status(401).json({ success: false, message: "Invalid or expired session." });
    }
    const user = await User.findById(payload.sub).select("accountStatus").lean();
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid or expired session." });
    }
    if (user.accountStatus === "Blocked") {
      return res.status(403).json({ success: false, message: "This user account is blocked. Contact support for assistance." });
    }
    req.userId = payload.sub;
    req.shopId = payload.shopId || null;
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, message: "Invalid or expired session." });
  }
}

export async function requireShop(req, res, next) {
  if (!req.shopId || !mongoose.isValidObjectId(req.shopId)) {
    return res.status(403).json({ success: false, message: "Select an authorized shop." });
  }
  try {
    const shop = await Shop.findById(req.shopId).select("accountStatus archivedAt").lean();
    if (!shop) return res.status(403).json({ success: false, message: "This company account is unavailable." });
    if (shop.archivedAt) {
      return res.status(403).json({ success: false, message: "This company account is archived. Contact support for assistance." });
    }
    if (shop.accountStatus === "Suspended") {
      return res.status(403).json({ success: false, message: "This company account is suspended. Contact support for assistance." });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireRole(...roles) {
  return async (req, res, next) => {
    if (!req.userId || !req.shopId) {
      return res.status(403).json({ success: false, message: "Shop access is required." });
    }

    const membership = req.staff || await Staff.findOne({
      shop: req.shopId,
      user: req.userId,
      active: true,
    }).lean();

    if (!membership || !roles.includes(membership.role)) {
      return res.status(403).json({ success: false, message: "You do not have permission for this action." });
    }

    req.staff = membership;
    return next();
  };
}

export function requirePermission(permission) {
  return async (req, res, next) => {
    if (!req.userId || !req.shopId) {
      return res.status(403).json({ success: false, message: "Shop access is required." });
    }

    const membership = req.staff || await Staff.findOne({
      shop: req.shopId,
      user: req.userId,
      active: true,
    }).lean();

    if (!membership || membership.permissions?.[permission] !== true) {
      return res.status(403).json({ success: false, message: "You do not have permission for this action." });
    }

    req.staff = membership;
    return next();
  };
}
