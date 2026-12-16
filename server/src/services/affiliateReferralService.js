import SuperAdminTeamMember from "../models/SuperAdminTeamMember.js";

export function normalizeAffiliateReferralCode(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

export function isAffiliateReferralCode(value) {
  return /^UK-[A-F0-9]{12}$/.test(value);
}

export async function findActiveAffiliateByReferralCode(referralCode) {
  if (!isAffiliateReferralCode(referralCode)) return null;
  return SuperAdminTeamMember.findOne({
    referralCode,
    role: "Affiliate Marketer",
    active: true,
  });
}
