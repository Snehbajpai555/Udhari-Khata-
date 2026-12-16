import assert from "node:assert/strict";
import test from "node:test";
import { calculateAffiliateCommission } from "../src/services/affiliateCommissionService.js";

test("calculates percentage commission in paise with half-up rounding", () => {
  assert.equal(calculateAffiliateCommission(12345, {
    commissionType: "percentage",
    commissionRateBps: 750,
  }), 926);
});

test("uses the configured fixed commission for each successful payment", () => {
  assert.equal(calculateAffiliateCommission(50000, {
    commissionType: "fixed",
    commissionAmountPaise: 1250,
  }), 1250);
});

test("rejects malformed commission settings rather than crediting an invalid amount", () => {
  assert.throws(() => calculateAffiliateCommission(10000, {
    commissionType: "percentage",
    commissionRateBps: 10001,
  }));
  assert.throws(() => calculateAffiliateCommission(0, {
    commissionType: "fixed",
    commissionAmountPaise: 1,
  }));
});
