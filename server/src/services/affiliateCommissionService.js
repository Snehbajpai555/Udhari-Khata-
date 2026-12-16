export function calculateAffiliateCommission(paymentAmountPaise, affiliate) {
  if (!Number.isSafeInteger(paymentAmountPaise) || paymentAmountPaise <= 0) {
    throw new Error("Payment amount must be a positive integer in paise.");
  }

  if (affiliate.commissionType === "percentage") {
    if (!Number.isInteger(affiliate.commissionRateBps) ||
      affiliate.commissionRateBps < 0 ||
      affiliate.commissionRateBps > 10000) {
      throw new Error("Affiliate commission rate must be between 0 and 10000 basis points.");
    }
    const weightedAmount = BigInt(paymentAmountPaise) * BigInt(affiliate.commissionRateBps);
    return Number((weightedAmount + 5000n) / 10000n);
  }

  if (affiliate.commissionType === "fixed") {
    if (!Number.isSafeInteger(affiliate.commissionAmountPaise) || affiliate.commissionAmountPaise < 0) {
      throw new Error("Affiliate fixed commission must be a non-negative integer in paise.");
    }
    return affiliate.commissionAmountPaise;
  }

  throw new Error("Affiliate commission type is invalid.");
}
