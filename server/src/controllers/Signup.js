import User from "../models/User.js";
import Shop from "../models/Shop.js";
import Staff from "../models/Staff.js";
import { hashPassword } from "../utils/password.js";
import { signAccessToken } from "../utils/tokens.js";
import {
  findActiveAffiliateByReferralCode,
  normalizeAffiliateReferralCode,
} from "../services/affiliateReferralService.js";

const isEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export async function signup(req, res, next) {
  const {
    name,
    businessName,
    email,
    password,
    role,
    phone,
    openingBalancePaise: legacyOpeningBalancePaise,
    openingCashPaise: submittedOpeningCashPaise,
    openingBankPaise: submittedOpeningBankPaise,
    referralCode: submittedReferralCode,
  } = req.body ?? {};
  const referralCode = normalizeAffiliateReferralCode(submittedReferralCode);
  const hasSplitOpeningBalance = submittedOpeningCashPaise !== undefined ||
    submittedOpeningBankPaise !== undefined;
  const openingCashPaise = hasSplitOpeningBalance
    ? submittedOpeningCashPaise ?? 0
    : legacyOpeningBalancePaise ?? 0;
  const openingBankPaise = hasSplitOpeningBalance ? submittedOpeningBankPaise ?? 0 : 0;
  const openingBalancePaise = openingCashPaise + openingBankPaise;

  if (
    typeof name !== "string" ||
    !name.trim() ||
    typeof businessName !== "string" ||
    !businessName.trim() ||
    typeof email !== "string" ||
    !isEmail(email.trim()) ||
    typeof phone !== "string" ||
    !phone.trim() ||
    typeof password !== "string" ||
    password.length < 8 ||
    typeof role !== "string" ||
    !User.schema.path("role").enumValues.includes(role) ||
    (submittedReferralCode !== undefined &&
      (typeof submittedReferralCode !== "string" || submittedReferralCode.length > 32)) ||
    (submittedOpeningCashPaise !== undefined &&
      (!Number.isSafeInteger(submittedOpeningCashPaise) || submittedOpeningCashPaise < 0)) ||
    (submittedOpeningBankPaise !== undefined &&
      (!Number.isSafeInteger(submittedOpeningBankPaise) || submittedOpeningBankPaise < 0)) ||
    (legacyOpeningBalancePaise !== undefined &&
      (!Number.isSafeInteger(legacyOpeningBalancePaise) ||
        legacyOpeningBalancePaise < 0 ||
        (hasSplitOpeningBalance && legacyOpeningBalancePaise !== openingBalancePaise))) ||
    !Number.isSafeInteger(openingBalancePaise) ||
    openingBalancePaise < 0
  ) {
    return res.status(400).json({
      message: "Provide valid account details and a non-negative opening investment amount.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const lastLoginAt = new Date();

  try {
    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { phone: normalizedPhone }],
    });
    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email or phone number already exists.",
      });
    }

    const affiliate = referralCode
      ? await findActiveAffiliateByReferralCode(referralCode)
      : null;
    if (referralCode && !affiliate) {
      return res.status(400).json({ message: "This affiliate referral code is invalid or inactive." });
    }

    const user = await User.create({
      name: name.trim(),
      businessName: businessName.trim(),
      email: normalizedEmail,
      password: await hashPassword(password),
      role,
      phone: normalizedPhone,
      lastLoginAt,
      referredByAffiliate: affiliate?._id || null,
      referralCode: affiliate ? referralCode : "",
      referredAt: affiliate ? lastLoginAt : null,
    });

    const shop = await Shop.create({
      name: businessName.trim(),
      owner: user._id,
      businessType: role,
      phone: normalizedPhone,
      email: normalizedEmail,
      openingBalancePaise,
      openingCashPaise,
      openingBankPaise,
      lastLoginAt,
    });

    const permissions = {
      customers: true,
      transactions: true,
      inventory: true,
      reports: true,
      settings: true,
    };
    await Staff.create({
      shop: shop._id,
      user: user._id,
      role: "Owner",
      permissions,
    });

    const accessToken = signAccessToken(user, shop.id);

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      accessToken,
      shop: { id: shop.id, name: shop.name, businessType: shop.businessType, role: "Owner", permissions },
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
    if (error?.code === 11000) {
      return res.status(409).json({
        message: "An account with this email or phone number already exists.",
      });
    }
    return next(error);
  }
}
