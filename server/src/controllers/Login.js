import User from "../models/User.js";
import Staff from "../models/Staff.js";
import Shop from "../models/Shop.js";
import { verifyPassword } from "../utils/password.js";
import { signAccessToken } from "../utils/tokens.js";
import {
  findActiveAffiliateByReferralCode,
  normalizeAffiliateReferralCode,
} from "../services/affiliateReferralService.js";

const isEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export async function login(req, res, next) {
  const { email, phone, password, referralCode: submittedReferralCode } = req.body ?? {};
  const referralCode = normalizeAffiliateReferralCode(submittedReferralCode);
  const hasEmail = email !== undefined;
  const hasPhone = phone !== undefined;

  if (
    hasEmail === hasPhone ||
    (hasEmail && (typeof email !== "string" || !isEmail(email.trim()))) ||
    (hasPhone && (typeof phone !== "string" || !phone.trim())) ||
    (submittedReferralCode !== undefined &&
      (typeof submittedReferralCode !== "string" || submittedReferralCode.length > 32)) ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({
      message: "Provide either a valid email or phone number, and a password.",
    });
  }

  try {
    const query = hasEmail
      ? { email: email.trim().toLowerCase() }
      : { phone: phone.trim() };
    const user = await User.findOne(query).select("+password");
    if (!user || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({ message: "Invalid credentials." });
    }
    if (user.accountStatus === "Blocked") {
      return res.status(403).json({
        success: false,
        message: "This user account is blocked. Contact support for assistance.",
      });
    }

    if (referralCode && !user.referredByAffiliate) {
      const affiliate = await findActiveAffiliateByReferralCode(referralCode);
      if (!affiliate) {
        return res.status(400).json({ message: "This affiliate referral code is invalid or inactive." });
      }
      await User.updateOne(
        { _id: user._id, referredByAffiliate: null },
        {
          $set: {
            referredByAffiliate: affiliate._id,
            referralCode,
            referredAt: new Date(),
          },
        },
      );
    }

    const memberships = await Staff.find({ user: user._id, active: true })
      .sort({ updatedAt: -1 })
      .populate("shop", "name businessType accountStatus archivedAt")
      .lean();
    const membership = memberships.find((item) =>
      item.shop && !item.shop.archivedAt && item.shop.accountStatus !== "Suspended",
    );
    if (memberships.length && !membership) {
      return res.status(403).json({
        success: false,
        message: "Your company account is suspended or archived. Contact support for assistance.",
      });
    }
    const lastLoginAt = new Date();
    user.lastLoginAt = lastLoginAt;
    await user.save();
    const shop = membership?.shop || null;
    if (shop) {
      await Shop.updateOne(
        { _id: shop._id },
        { $max: { lastLoginAt } },
      );
    }
    const accessToken = signAccessToken(user, shop?._id.toString());

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      accessToken,
      shop: shop ? {
        id: shop._id.toString(),
        name: shop.name,
        businessType: shop.businessType,
        role: membership.role,
        permissions: membership.permissions,
      } : null,
      user: {
        id: user.id,
        name: user.name,
        businessName: user.businessName,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (error) {
    return next(error);
  }
}
