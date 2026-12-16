import mongoose from "mongoose";
import Shop from "../models/Shop.js";
import Transaction from "../models/Transaction.js";

const cashMovementPipeline = (shopId) => [
  { $match: { shop: shopId, status: "Completed", type: { $ne: "Reversal" } } },
  {
    $project: {
      cashMovementPaise: {
        $switch: {
          branches: [
            { case: { $eq: ["$type", "Payment Received"] }, then: "$amountPaise" },
            { case: { $eq: ["$type", "Business Receipt"] }, then: "$amountPaise" },
            { case: { $eq: ["$type", "Cash Sale"] }, then: { $ifNull: ["$amountPaidPaise", 0] } },
            {
              case: { $in: ["$type", ["Purchase", "Sales Return"]] },
              then: { $multiply: [-1, { $ifNull: ["$amountPaidPaise", 0] }] },
            },
            { case: { $eq: ["$type", "Purchase Return"] }, then: { $ifNull: ["$amountPaidPaise", 0] } },
            {
              case: { $in: ["$type", ["Supplier Payment", "Expense"]] },
              then: { $multiply: [-1, "$amountPaise"] },
            },
          ],
          default: 0,
        },
      },
    },
  },
  { $group: { _id: null, netMovementPaise: { $sum: "$cashMovementPaise" } } },
];

export function getOpeningBalancePaise(shop) {
  if (!shop) return 0;
  const legacyInvestmentPaise = Math.round(Number(shop.openingInvestment || 0) * 100);
  const legacyOpeningBalancePaise = shop.openingBalancePaise || legacyInvestmentPaise;
  const openingCashPaise = shop.openingCashPaise || 0;
  const openingBankPaise = shop.openingBankPaise || 0;
  const hasSplitOpeningBalance =
    (shop.openingCashPaise !== undefined || shop.openingBankPaise !== undefined) &&
    (openingCashPaise > 0 || openingBankPaise > 0 || legacyOpeningBalancePaise === 0);
  return hasSplitOpeningBalance
    ? openingCashPaise + openingBankPaise
    : legacyOpeningBalancePaise;
}

export async function getCurrentCashBalance(shopId) {
  const [shop, movement] = await Promise.all([
    Shop.findById(shopId).lean(),
    Transaction.aggregate(cashMovementPipeline(new mongoose.Types.ObjectId(String(shopId)))),
  ]);
  const openingBalancePaise = getOpeningBalancePaise(shop);
  const allTimeNetMovementPaise = movement[0]?.netMovementPaise || 0;
  return {
    openingBalancePaise,
    allTimeNetMovementPaise,
    currentBalancePaise: openingBalancePaise + allTimeNetMovementPaise,
  };
}
