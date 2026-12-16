import test from "node:test";
import assert from "node:assert/strict";
import { getOpeningBalancePaise } from "../src/services/cashBalanceService.js";

test("treats a legacy opening balance as opening cash", () => {
  assert.equal(getOpeningBalancePaise({ openingBalancePaise: 12500 }), 12500);
  assert.equal(getOpeningBalancePaise({ openingInvestment: 125 }), 12500);
});

test("sums separated opening cash and bank balances", () => {
  assert.equal(getOpeningBalancePaise({
    openingCashPaise: 2500,
    openingBankPaise: 10000,
    openingBalancePaise: 12500,
  }), 12500);
});

test("falls back to legacy data when split fields are unset or default to zero", () => {
  assert.equal(getOpeningBalancePaise({
    openingCashPaise: 0,
    openingBankPaise: 0,
    openingBalancePaise: 12500,
  }), 12500);
});
