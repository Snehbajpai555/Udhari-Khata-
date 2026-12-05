import express from "express";
import { z } from "zod";
import Transaction from "../models/Transaction.js";
import { requireAuth, requireShop, requirePermission, requireRole } from "../middlewares/auth.js";
import { updateCashbookEntry } from "../services/ledgerService.js";
import { getCurrentCashBalance } from "../services/cashBalanceService.js";

const router = express.Router();
router.use(requireAuth, requireShop, requirePermission("transactions"));

router.get("/", async (req, res, next) => {
  try {
    const filter = { shop: req.shopId, status: "Completed" };
    if (req.query.from || req.query.to) {
      filter.transactionDate = {};
      if (req.query.from) filter.transactionDate.$gte = new Date(req.query.from);
      if (req.query.to) {
        const to = new Date(req.query.to);
        to.setHours(23, 59, 59, 999);
        filter.transactionDate.$lte = to;
      }
    }

    const [transactions, cashBalance] = await Promise.all([
      Transaction.find(filter)
        .populate("customer", "name outstandingPaise")
        .populate("supplier", "name outstandingPaise")
        .populate("businessOperation", "partyName title")
        .populate("reversalOf", "type amountPaise amountPaidPaise")
        .sort({ transactionDate: -1 })
        .limit(500)
        .lean(),
      getCurrentCashBalance(req.shopId),
    ]);

    const data = transactions.flatMap((transaction) => {
      let direction = null;
      let amountPaise = 0;
      if (transaction.type === "Payment Received") {
        direction = "Received";
        amountPaise = transaction.amountPaise;
      } else if (transaction.type === "Business Receipt") {
        direction = "Received";
        amountPaise = transaction.amountPaise;
      } else if (transaction.type === "Cash Sale") {
        direction = "Received";
        amountPaise = transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Purchase") {
        direction = "Paid";
        amountPaise = transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Sales Return") {
        direction = "Paid";
        amountPaise = transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Purchase Return") {
        direction = "Received";
        amountPaise = transaction.amountPaidPaise || 0;
      } else if (transaction.type === "Supplier Payment" || transaction.type === "Expense") {
        direction = "Paid";
        amountPaise = transaction.amountPaise;
      } else if (transaction.type === "Reversal" && transaction.reversalOf) {
        const reversed = transaction.reversalOf;
        if (["Cash Sale", "Payment Received", "Business Receipt", "Sales Return"].includes(reversed.type)) {
          direction = "Paid";
          amountPaise = reversed.type === "Cash Sale" ? reversed.amountPaidPaise || 0 : reversed.amountPaise;
          if (reversed.type === "Sales Return") amountPaise = reversed.amountPaidPaise || 0;
        } else if (reversed.type === "Purchase Return") {
          direction = "Paid";
          amountPaise = reversed.amountPaidPaise || 0;
        } else if (["Purchase", "Supplier Payment", "Expense"].includes(reversed.type)) {
          direction = "Received";
          amountPaise = reversed.type === "Purchase" ? reversed.amountPaidPaise || 0 : reversed.amountPaise;
        }
      }
      if (!direction || amountPaise <= 0) return [];
      const editable = ["Cash Sale", "Purchase", "Payment Received", "Supplier Payment", "Expense"]
        .includes(transaction.type);
      const amountEditable = !(
        ["Cash Sale", "Purchase"].includes(transaction.type) &&
        (transaction.returnedPaise || 0) > 0
      );
      const maxAmountPaise = transaction.type === "Cash Sale" || transaction.type === "Purchase"
        ? transaction.amountPaise
        : transaction.type === "Payment Received"
          ? transaction.amountPaise + (transaction.customer?.outstandingPaise || 0)
          : transaction.type === "Supplier Payment"
            ? transaction.amountPaise + (transaction.supplier?.outstandingPaise || 0)
            : null;
      return [{
        id: transaction._id,
        date: transaction.transactionDate,
        type: direction,
        sourceType: transaction.type,
        description: transaction.description,
        party: transaction.customer?.name || transaction.supplier?.name ||
          transaction.businessOperation?.partyName || transaction.businessOperation?.title || "",
        account: transaction.paymentMethod,
        amountPaise,
        reference: transaction.reference,
        editable,
        amountEditable,
        zeroAllowed: transaction.type === "Cash Sale" || transaction.type === "Purchase",
        maxAmountPaise,
      }];
    });

    const summary = data.reduce((result, entry) => {
      const directionKey = entry.type === "Received" ? "receivedPaise" : "paidPaise";
      result[directionKey] += entry.amountPaise;
      if (!result.byMethod[entry.account]) {
        result.byMethod[entry.account] = { receivedPaise: 0, paidPaise: 0 };
      }
      result.byMethod[entry.account][directionKey] += entry.amountPaise;
      return result;
    }, { receivedPaise: 0, paidPaise: 0, byMethod: {} });
    summary.netMovementPaise = summary.receivedPaise - summary.paidPaise;
    summary.openingBalancePaise = cashBalance.openingBalancePaise;
    summary.allTimeNetMovementPaise = cashBalance.allTimeNetMovementPaise;
    summary.currentBalancePaise = cashBalance.currentBalancePaise;
    summary.closingBalancePaise = summary.currentBalancePaise;

    return res.json({
      success: true,
      data,
      summary: {
        ...summary,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/:id", requireRole("Owner", "Manager"), async (req, res, next) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid transaction ID." });
  }
  const parsed = z.object({
    transactionDate: z.string().datetime({ offset: true }),
    description: z.string().trim().max(300),
    amountPaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    paymentMethod: z.enum(["Cash", "UPI", "Bank", "Cheque"]),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a valid date, description, amount, and account." });
  }
  try {
    const data = await updateCashbookEntry({
      shopId: req.shopId,
      actorId: req.userId,
      transactionId: req.params.id,
      ipAddress: req.ip,
      ...parsed.data,
    });
    return res.json({ success: true, data });
  } catch (error) {
    if (error?.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return next(error);
  }
});

export default router;
