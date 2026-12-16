const REFERRAL_CODE_KEY = "udhari-affiliate-referral-code";

export function getAffiliateReferralCode() {
  try {
    const storedCode = sessionStorage.getItem(REFERRAL_CODE_KEY);
    const queryCode = new URLSearchParams(window.location.search).get("ref");
    const code = storedCode || queryCode || "";
    return code.trim().toUpperCase();
  } catch {
    return "";
  }
}

export function rememberAffiliateReferralCode(code) {
  try {
    if (code && !sessionStorage.getItem(REFERRAL_CODE_KEY)) {
      sessionStorage.setItem(REFERRAL_CODE_KEY, code.trim().toUpperCase());
    }
  } catch {
    // Referral tracking must not block authentication if storage is unavailable.
  }
}

export function clearAffiliateReferralCode() {
  try {
    sessionStorage.removeItem(REFERRAL_CODE_KEY);
  } catch {
    // Referral tracking must not block authentication if storage is unavailable.
  }
}
