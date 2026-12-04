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

export async function getCurrentCashBalance(shopId) {
  const [shop, movement] = await Promise.all([
    Shop.findById(shopId).select("openingBalancePaise").lean(),
    Transaction.aggregate(cashMovementPipeline(new mongoose.Types.ObjectId(String(shopId)))),
  ]);
  const openingBalancePaise = shop?.openingBalancePaise || 0;
  const allTimeNetMovementPaise = movement[0]?.netMovementPaise || 0;
  return {
    openingBalancePaise,
    allTimeNetMovementPaise,
    currentBalancePaise: openingBalancePaise + allTimeNetMovementPaise,
  };
}
