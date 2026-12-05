import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { z } from "zod";
import Invoice from "../models/Invoice.js";
import Shop from "../models/Shop.js";
import Staff from "../models/Staff.js";
import SuperAdminAuditLog from "../models/SuperAdminAuditLog.js";
import User from "../models/User.js";
import { BUSINESS_TYPES } from "../config/businessTypes.js";
import { requireSuperAdmin, signSuperAdminToken } from "../middlewares/superAdminAuth.js";

const router = express.Router();
const INACTIVE_AFTER_DAYS = 60;

function sameSecret(left, right) {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function getActivityStatus(lastLoginAt, now = new Date()) {
  if (!lastLoginAt) return "Inactive";
  return now.getTime() - new Date(lastLoginAt).getTime() <= INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000
    ? "Active"
    : "Inactive";
}

function serializeCompany(shop, owner, staffCount, invoiceCount, now) {
  return {
    id: String(shop._id),
    name: shop.name,
    businessType: shop.businessType,
    phone: shop.phone || owner?.phone || "",
    email: shop.email || owner?.email || "",
    address: shop.address || "",
    createdAt: shop.createdAt,
    updatedAt: shop.updatedAt,
    lastLoginAt: shop.lastLoginAt,
    activityStatus: getActivityStatus(shop.lastLoginAt, now),
    accountStatus: shop.archivedAt ? "Archived" : shop.accountStatus || "Active",
    archivedAt: shop.archivedAt || null,
    owner: owner ? {
      id: String(owner._id),
      name: owner.name,
      email: owner.email,
      phone: owner.phone,
      joinedAt: owner.createdAt,
      lastLoginAt: owner.lastLoginAt,
    } : null,
    staffCount,
    invoiceCount,
    subscriptionPlan: shop.subscriptionPlan || "Free",
    paymentStatus: shop.paymentStatus || "Unpaid",
    subscriptionStartedAt: shop.subscriptionStartedAt,
    subscriptionExpiresAt: shop.subscriptionExpiresAt,
  };
}

function auditCompanyState(shop) {
  return {
    accountStatus: shop.archivedAt ? "Archived" : shop.accountStatus || "Active",
    subscriptionPlan: shop.subscriptionPlan || "Free",
    paymentStatus: shop.paymentStatus || "Unpaid",
    subscriptionStartedAt: shop.subscriptionStartedAt || null,
    subscriptionExpiresAt: shop.subscriptionExpiresAt || null,
  };
}

function auditActor(req) {
  return req.superAdminEmail || process.env.SUPER_ADMIN_EMAIL || "super-admin";
}

async function getCompanyCounts(shopId) {
  const [staffCount, invoiceCount] = await Promise.all([
    Staff.countDocuments({ shop: shopId, active: true }),
    Invoice.countDocuments({ shop: shopId }),
  ]);
  return { staffCount, invoiceCount };
}

async function appendAudit(req, session, action, before, after, shop) {
  await SuperAdminAuditLog.create([{
    actorEmail: auditActor(req),
    action,
    companyId: shop._id,
    companyName: shop.name,
    before,
    after,
  }], { session });
}

router.post("/login", async (req, res) => {
  const schema = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(256),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a valid Super Admin email and password." });
  }

  const configuredEmail = process.env.SUPER_ADMIN_EMAIL;
  const configuredPassword = process.env.SUPER_ADMIN_PASSWORD;
  const secret = process.env.SUPER_ADMIN_JWT_SECRET;
  if (!configuredEmail || !configuredPassword || !secret || secret.length < 32) {
    return res.status(503).json({ success: false, message: "Super Admin credentials are not configured on the server." });
  }

  const emailMatches = sameSecret(parsed.data.email.toLowerCase(), configuredEmail.trim().toLowerCase());
  const passwordMatches = sameSecret(parsed.data.password, configuredPassword);
  if (!emailMatches || !passwordMatches) {
    return res.status(401).json({ success: false, message: "Invalid Super Admin credentials." });
  }

  try {
    return res.json({ success: true, accessToken: signSuperAdminToken(configuredEmail.trim()), admin: { email: configuredEmail.trim() } });
  } catch (error) {
    return res.status(503).json({ success: false, message: error.message });
  }
});

router.use(requireSuperAdmin);

router.get("/dashboard", async (_req, res, next) => {
  try {
    const now = new Date();
    const inactiveBefore = new Date(now.getTime() - INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const activeAccount = { archivedAt: null, accountStatus: { $ne: "Suspended" } };
    const availableAccount = { archivedAt: null };
    const [totalCompanies, activeCompanies, inactiveCompanies, suspendedCompanies, archivedCompanies, newCompaniesToday, premiumCompanies, paidCompanies] = await Promise.all([
      Shop.countDocuments(availableAccount),
      Shop.countDocuments({ ...activeAccount, lastLoginAt: { $gte: inactiveBefore } }),
      Shop.countDocuments({
        ...activeAccount,
        $or: [{ lastLoginAt: { $lt: inactiveBefore } }, { lastLoginAt: null }],
      }),
      Shop.countDocuments({ archivedAt: null, accountStatus: "Suspended" }),
      Shop.countDocuments({ archivedAt: { $ne: null } }),
      Shop.countDocuments({ createdAt: { $gte: today } }),
      Shop.countDocuments({ ...availableAccount, subscriptionPlan: "Premium" }),
      Shop.countDocuments({ ...availableAccount, paymentStatus: "Paid" }),
    ]);
    return res.json({
      success: true,
      data: {
        totalCompanies,
        activeCompanies,
        inactiveCompanies,
        suspendedCompanies,
        archivedCompanies,
        newCompaniesToday,
        premiumCompanies,
        freeCompanies: totalCompanies - premiumCompanies,
        paidCompanies,
        unpaidCompanies: totalCompanies - paidCompanies,
        inactiveAfterDays: INACTIVE_AFTER_DAYS,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/owners", async (req, res, next) => {
  const schema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(120).optional().default(""),
  });
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid owner search." });

  try {
    const { page, limit, search } = parsed.data;
    const ownerIds = await Staff.distinct("user", { role: "Owner", active: true });
    const filter = { _id: { $in: ownerIds } };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [{ name: regex }, { email: regex }, { phone: regex }, { businessName: regex }];
    }
    const [owners, total] = await Promise.all([
      User.find(filter)
        .select("name email phone businessName")
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: owners.map((owner) => ({
        id: String(owner._id),
        name: owner.name,
        email: owner.email,
        phone: owner.phone,
        businessName: owner.businessName,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/companies", async (req, res, next) => {
  const schema = z.object({
    ownerId: z.string().refine(mongoose.isValidObjectId, "Invalid owner ID."),
    name: z.string().trim().min(1).max(120),
    businessType: z.enum(BUSINESS_TYPES),
    phone: z.string().trim().max(20).optional().default(""),
    email: z.string().trim().max(254).email().or(z.literal("")).optional().default(""),
    address: z.string().trim().max(300).optional().default(""),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid owner, company name, business type, and contact details." });

  let session;
  try {
    const owner = await User.findById(parsed.data.ownerId).select("name email phone").lean();
    if (!owner) return res.status(404).json({ success: false, message: "Selected owner was not found." });

    session = await mongoose.startSession();
    let company;
    await session.withTransaction(async () => {
      [company] = await Shop.create([{
        name: parsed.data.name,
        owner: owner._id,
        businessType: parsed.data.businessType,
        phone: parsed.data.phone || owner.phone,
        email: (parsed.data.email || owner.email).toLowerCase(),
        address: parsed.data.address,
        accountStatus: "Active",
      }], { session });
      await Staff.create([{
        shop: company._id,
        user: owner._id,
        role: "Owner",
        permissions: { customers: true, transactions: true, inventory: true, reports: true, settings: true },
      }], { session });
      await appendAudit(req, session, "company.created", null, {
        accountStatus: "Active",
        businessType: company.businessType,
        ownerId: String(owner._id),
      }, company);
    });
    return res.status(201).json({
      success: true,
      data: serializeCompany(company, owner, 1, 0, new Date()),
    });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.get("/companies", async (req, res, next) => {
  const schema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional().default(""),
    activity: z.enum(["Active", "Inactive"]).optional(),
    plan: z.enum(["Free", "Premium"]).optional(),
    payment: z.enum(["Paid", "Unpaid"]).optional(),
    status: z.enum(["Active", "Suspended", "Archived"]).optional(),
  });
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid company filters." });

  try {
    const { page, limit, search, activity, plan, payment, status } = parsed.data;
    const filter = {};
    const conditions = [];
    if (plan) filter.subscriptionPlan = plan;
    if (payment) filter.paymentStatus = payment;
    if (status === "Archived") conditions.push({ archivedAt: { $ne: null } });
    else {
      conditions.push({ archivedAt: null });
      if (status === "Suspended") conditions.push({ accountStatus: "Suspended" });
      if (status === "Active") conditions.push({ accountStatus: { $ne: "Suspended" } });
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const users = await User.find({
        $or: [{ name: regex }, { email: regex }, { phone: regex }, { businessName: regex }],
      }).select("_id").lean();
      const ownerIds = users.map((user) => user._id);
      conditions.push({ $or: [
        { name: regex },
        { phone: regex },
        { email: regex },
        ...(ownerIds.length ? [{ owner: { $in: ownerIds } }] : []),
      ] });
    }
    if (activity) {
      const inactiveBefore = new Date(Date.now() - INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000);
      conditions.push(activity === "Active"
        ? { lastLoginAt: { $gte: inactiveBefore } }
        : { $or: [{ lastLoginAt: { $lt: inactiveBefore } }, { lastLoginAt: null }] });
    }
    if (conditions.length) filter.$and = conditions;

    const [shops, total] = await Promise.all([
      Shop.find(filter)
        .populate("owner", "name email phone createdAt lastLoginAt")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Shop.countDocuments(filter),
    ]);
    const shopIds = shops.map((shop) => shop._id);
    const [staffCounts, invoiceCounts] = await Promise.all([
      Staff.aggregate([
        { $match: { shop: { $in: shopIds }, active: true } },
        { $group: { _id: "$shop", count: { $sum: 1 } } },
      ]),
      Invoice.aggregate([
        { $match: { shop: { $in: shopIds } } },
        { $group: { _id: "$shop", count: { $sum: 1 } } },
      ]),
    ]);
    const staffCountByShop = new Map(staffCounts.map((entry) => [String(entry._id), entry.count]));
    const invoiceCountByShop = new Map(invoiceCounts.map((entry) => [String(entry._id), entry.count]));
    const now = new Date();
    return res.json({
      success: true,
      data: shops.map((shop) => serializeCompany(
        shop,
        shop.owner,
        staffCountByShop.get(String(shop._id)) || 0,
        invoiceCountByShop.get(String(shop._id)) || 0,
        now,
      )),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/audit-logs", async (req, res, next) => {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid audit history filters." });

  try {
    const { page, limit } = parsed.data;
    const [data, total] = await Promise.all([
      SuperAdminAuditLog.find()
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SuperAdminAuditLog.countDocuments(),
    ]);
    return res.json({
      success: true,
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/companies/:id/status", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const parsed = z.object({
    accountStatus: z.enum(["Active", "Suspended"]),
    reason: z.string().trim().min(5).max(500),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Choose an account status and provide a reason of at least five characters." });

  let session;
  try {
    session = await mongoose.startSession();
    let resultStatus = 200;
    let resultMessage = "";
    await session.withTransaction(async () => {
      const company = await Shop.findById(req.params.id).session(session);
      if (!company) {
        resultStatus = 404;
        resultMessage = "Company not found.";
        return;
      }
      if (company.archivedAt) {
        resultStatus = 409;
        resultMessage = "Restore the archived company before changing its access status.";
        return;
      }
      if (company.accountStatus === parsed.data.accountStatus) return;

      const before = auditCompanyState(company);
      company.accountStatus = parsed.data.accountStatus;
      await company.save({ session });
      await appendAudit(req, session, `company.${parsed.data.accountStatus.toLowerCase()}`, before, {
        ...auditCompanyState(company),
        reason: parsed.data.reason,
      }, company);
    });
    if (resultStatus !== 200) return res.status(resultStatus).json({ success: false, message: resultMessage });
    const updated = await Shop.findById(req.params.id).populate("owner", "name email phone createdAt lastLoginAt").lean();
    if (!updated) return res.status(404).json({ success: false, message: "Company not found." });
    const counts = await getCompanyCounts(updated._id);
    return res.json({ success: true, data: serializeCompany(updated, updated.owner, counts.staffCount, counts.invoiceCount, new Date()) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.post("/companies/:id/archive", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const parsed = z.object({ reason: z.string().trim().min(5).max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Provide a reason of at least five characters to archive this company." });

  let session;
  try {
    session = await mongoose.startSession();
    let resultStatus = 200;
    let resultMessage = "";
    await session.withTransaction(async () => {
      const company = await Shop.findById(req.params.id).session(session);
      if (!company) {
        resultStatus = 404;
        resultMessage = "Company not found.";
        return;
      }
      if (company.archivedAt) {
        resultStatus = 409;
        resultMessage = "Company is already archived.";
        return;
      }
      const before = auditCompanyState(company);
      company.statusBeforeArchive = company.accountStatus || "Active";
      company.archivedAt = new Date();
      await company.save({ session });
      await appendAudit(req, session, "company.archived", before, {
        ...auditCompanyState(company),
        reason: parsed.data.reason,
      }, company);
    });
    if (resultStatus !== 200) return res.status(resultStatus).json({ success: false, message: resultMessage });
    const updated = await Shop.findById(req.params.id).populate("owner", "name email phone createdAt lastLoginAt").lean();
    if (!updated) return res.status(404).json({ success: false, message: "Company not found." });
    const counts = await getCompanyCounts(updated._id);
    return res.json({ success: true, data: serializeCompany(updated, updated.owner, counts.staffCount, counts.invoiceCount, new Date()) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.post("/companies/:id/restore", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const parsed = z.object({ reason: z.string().trim().min(5).max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Provide a reason of at least five characters to restore this company." });

  let session;
  try {
    session = await mongoose.startSession();
    let resultStatus = 200;
    let resultMessage = "";
    await session.withTransaction(async () => {
      const company = await Shop.findById(req.params.id).session(session);
      if (!company) {
        resultStatus = 404;
        resultMessage = "Company not found.";
        return;
      }
      if (!company.archivedAt) {
        resultStatus = 409;
        resultMessage = "Company is not archived.";
        return;
      }
      const before = auditCompanyState(company);
      company.accountStatus = company.statusBeforeArchive || "Active";
      company.archivedAt = null;
      company.statusBeforeArchive = null;
      await company.save({ session });
      await appendAudit(req, session, "company.restored", before, {
        ...auditCompanyState(company),
        reason: parsed.data.reason,
      }, company);
    });
    if (resultStatus !== 200) return res.status(resultStatus).json({ success: false, message: resultMessage });
    const updated = await Shop.findById(req.params.id).populate("owner", "name email phone createdAt lastLoginAt").lean();
    if (!updated) return res.status(404).json({ success: false, message: "Company not found." });
    const counts = await getCompanyCounts(updated._id);
    return res.json({ success: true, data: serializeCompany(updated, updated.owner, counts.staffCount, counts.invoiceCount, new Date()) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.get("/companies/:id", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  try {
    const shop = await Shop.findById(req.params.id)
      .populate("owner", "name email phone createdAt lastLoginAt")
      .lean();
    if (!shop) return res.status(404).json({ success: false, message: "Company not found." });
    const [memberships, invoiceCount] = await Promise.all([
      Staff.find({ shop: shop._id, active: true })
        .populate("user", "name email phone createdAt lastLoginAt")
        .sort({ createdAt: 1 })
        .lean(),
      Invoice.countDocuments({ shop: shop._id }),
    ]);
    const users = memberships.filter((item) => item.user).map((item) => ({
      id: String(item.user._id),
      name: item.user.name,
      email: item.user.email,
      phone: item.user.phone,
      role: item.role,
      joinedAt: item.user.createdAt,
      lastLoginAt: item.user.lastLoginAt,
    }));
    return res.json({
      success: true,
      data: {
        ...serializeCompany(shop, shop.owner, users.length, invoiceCount, new Date()),
        users,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/companies/:id/subscription", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const schema = z.object({
    subscriptionPlan: z.enum(["Free", "Premium"]),
    paymentStatus: z.enum(["Paid", "Unpaid"]),
    subscriptionStartedAt: z.string().date().or(z.literal("")).nullable(),
    subscriptionExpiresAt: z.string().date().or(z.literal("")).nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid plan, payment status, and subscription dates." });

  const { subscriptionPlan, paymentStatus, subscriptionStartedAt, subscriptionExpiresAt } = parsed.data;
  const startedAt = subscriptionStartedAt ? new Date(`${subscriptionStartedAt}T00:00:00.000Z`) : null;
  const expiresAt = subscriptionExpiresAt ? new Date(`${subscriptionExpiresAt}T23:59:59.999Z`) : null;
  if (startedAt && expiresAt && expiresAt < startedAt) {
    return res.status(400).json({ success: false, message: "Subscription expiry must be on or after the start date." });
  }
  if (subscriptionPlan === "Free" && paymentStatus === "Paid") {
    return res.status(400).json({ success: false, message: "A Free plan cannot be marked as paid." });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let notFound = false;
    await session.withTransaction(async () => {
      const company = await Shop.findById(req.params.id).session(session);
      if (!company) {
        notFound = true;
        return;
      }
      const before = auditCompanyState(company);
      company.subscriptionPlan = subscriptionPlan;
      company.paymentStatus = paymentStatus;
      company.subscriptionStartedAt = startedAt;
      company.subscriptionExpiresAt = expiresAt;
      await company.save({ session });
      await appendAudit(req, session, "subscription.updated", before, {
        ...auditCompanyState(company),
        paymentSource: "manual",
      }, company);
    });
    if (notFound) return res.status(404).json({ success: false, message: "Company not found." });
    const shop = await Shop.findById(req.params.id).populate("owner", "name email phone createdAt lastLoginAt").lean();
    if (!shop) return res.status(404).json({ success: false, message: "Company not found." });
    const counts = await getCompanyCounts(shop._id);
    return res.json({ success: true, data: serializeCompany(shop, shop.owner, counts.staffCount, counts.invoiceCount, new Date()) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

export default router;
