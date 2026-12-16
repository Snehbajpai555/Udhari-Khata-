import { createHash, timingSafeEqual } from "node:crypto";
import { randomBytes } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { z } from "zod";
import Invoice from "../models/Invoice.js";
import AdminActivityLog from "../models/AdminActivityLog.js";
import AdminAnnouncement from "../models/AdminAnnouncement.js";
import PlatformPayment from "../models/PlatformPayment.js";
import Shop from "../models/Shop.js";
import Staff from "../models/Staff.js";
import SupportTicket from "../models/SupportTicket.js";
import SuperAdminDepartment from "../models/SuperAdminDepartment.js";
import SuperAdminFollowUp from "../models/SuperAdminFollowUp.js";
import SuperAdminTeamMember from "../models/SuperAdminTeamMember.js";
import AffiliateCommission from "../models/AffiliateCommission.js";
import SubscriptionPlan from "../models/SubscriptionPlan.js";
import SuperAdminAuditLog from "../models/SuperAdminAuditLog.js";
import User from "../models/User.js";
import { BUSINESS_TYPES } from "../config/businessTypes.js";
import { requireSuperAdmin, requireSuperAdminPermission, signSuperAdminToken } from "../middlewares/superAdminAuth.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { hasSuperAdminPermission, permissionsForSuperAdminRole, SUPER_ADMIN_ROLES } from "../utils/superAdminRoles.js";
import { calculateAffiliateCommission } from "../services/affiliateCommissionService.js";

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
    subscriptionPlanId: shop.subscriptionPlanId ? String(shop.subscriptionPlanId) : null,
    subscriptionPricePaise: shop.subscriptionPricePaise || 0,
    subscriptionDurationDays: shop.subscriptionDurationDays || null,
    paymentStatus: shop.paymentStatus || "Unpaid",
    subscriptionStartedAt: shop.subscriptionStartedAt,
    subscriptionExpiresAt: shop.subscriptionExpiresAt,
  };
}

function auditCompanyState(shop) {
  return {
    accountStatus: shop.archivedAt ? "Archived" : shop.accountStatus || "Active",
    subscriptionPlan: shop.subscriptionPlan || "Free",
    subscriptionPlanId: shop.subscriptionPlanId ? String(shop.subscriptionPlanId) : null,
    subscriptionPricePaise: shop.subscriptionPricePaise || 0,
    subscriptionDurationDays: shop.subscriptionDurationDays || null,
    paymentStatus: shop.paymentStatus || "Unpaid",
    subscriptionStartedAt: shop.subscriptionStartedAt || null,
    subscriptionExpiresAt: shop.subscriptionExpiresAt || null,
  };
}

function auditActor(req) {
  return req.superAdminEmail || process.env.SUPER_ADMIN_EMAIL || "super-admin";
}

function defaultMemberPermissions(role) {
  return {
    customers: true,
    transactions: true,
    inventory: true,
    reports: role === "Manager",
    settings: false,
  };
}

function serializeMember(membership, user) {
  return {
    id: String(user._id),
    membershipId: String(membership._id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: membership.role,
    department: membership.department || "General",
    active: membership.active,
    permissions: {
      customers: membership.permissions?.customers === true,
      transactions: membership.permissions?.transactions === true,
      inventory: membership.permissions?.inventory === true,
      reports: membership.permissions?.reports === true,
      settings: membership.permissions?.settings === true,
    },
    joinedAt: membership.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function memberAuditState(membership, user) {
  return {
    userId: String(user._id),
    name: user.name,
    email: user.email,
    role: membership.role,
    department: membership.department || "General",
    active: membership.active,
    permissions: { ...membership.permissions },
  };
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

async function appendAdminActivity(req, action, resource, resourceId = "", details = null) {
  await AdminActivityLog.create({
    actorId: req.superAdminId || null,
    actorEmail: auditActor(req),
    action,
    resource,
    resourceId: String(resourceId || ""),
    details,
  });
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
  if (!secret || secret.length < 32) {
    return res.status(503).json({ success: false, message: "Super Admin authentication is not configured on the server." });
  }

  const email = parsed.data.email.toLowerCase();
  if (configuredEmail && configuredPassword &&
    sameSecret(email, configuredEmail.trim().toLowerCase()) &&
    sameSecret(parsed.data.password, configuredPassword)) {
    const admin = {
      email: configuredEmail.trim().toLowerCase(),
      name: "Super Admin",
      role: "Super Admin",
      permissions: permissionsForSuperAdminRole("Super Admin"),
    };
    try {
      return res.json({
        success: true,
        accessToken: signSuperAdminToken(admin),
        admin,
      });
    } catch (error) {
      return res.status(503).json({ success: false, message: error.message });
    }
  }

  const member = await SuperAdminTeamMember.findOne({ email, active: true }).select("+password");
  if (!member || !(await verifyPassword(parsed.data.password, member.password))) {
    return res.status(401).json({ success: false, message: "Invalid Super Admin credentials." });
  }
  member.lastLoginAt = new Date();
  await member.save();
  const admin = {
    id: String(member._id),
    email: member.email,
    name: member.name,
    role: member.role,
    permissions: permissionsForSuperAdminRole(member.role),
  };
  try {
    return res.json({
      success: true,
      accessToken: signSuperAdminToken({ ...admin, memberId: admin.id }),
      admin,
    });
  } catch (error) {
    return res.status(503).json({ success: false, message: error.message });
  }
});

router.use(requireSuperAdmin);

router.get("/me", async (req, res) => {
  return res.json({
    success: true,
    admin: {
      id: req.superAdminId || null,
      email: req.superAdminEmail,
      name: req.superAdminName,
      role: req.superAdminRole,
      permissions: permissionsForSuperAdminRole(req.superAdminRole),
    },
  });
});

function serializeAdminTeamMember(member) {
  const referralCode = member.referralCode || "";
  const customerAppUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
  return {
    id: String(member._id),
    name: member.name,
    email: member.email,
    phone: member.phone || "",
    role: member.role,
    departmentId: member.departmentId?._id ? String(member.departmentId._id) : member.departmentId ? String(member.departmentId) : "",
    department: member.departmentId?.name || "",
    referralCode,
    referralUrl: referralCode ? `${customerAppUrl}/signup?ref=${encodeURIComponent(referralCode)}` : "",
    commissionType: member.commissionType || "percentage",
    commissionRateBps: member.commissionRateBps || 0,
    commissionAmountPaise: member.commissionAmountPaise || 0,
    active: member.active,
    lastLoginAt: member.lastLoginAt,
    createdAt: member.createdAt,
  };
}

async function ensureAffiliateDepartment(createdByEmail) {
  try {
    return await SuperAdminDepartment.findOneAndUpdate(
      { nameKey: "affiliate marketing" },
      {
        $set: { active: true },
        $setOnInsert: {
          name: "Affiliate Marketing",
          nameKey: "affiliate marketing",
          description: "Affiliate referrals and commission management.",
          createdByEmail,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const department = await SuperAdminDepartment.findOne({ nameKey: "affiliate marketing" });
    if (!department) throw error;
    return department;
  }
}

async function generateAffiliateReferralCode() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = `UK-${randomBytes(6).toString("hex").toUpperCase()}`;
    if (!await SuperAdminTeamMember.exists({ referralCode: code })) return code;
  }
  throw new Error("Could not generate a unique affiliate referral code.");
}

function serializeDepartment(department) {
  return {
    id: String(department._id),
    name: department.name,
    description: department.description,
    active: department.active,
    createdAt: department.createdAt,
  };
}

router.get("/team", requireSuperAdminPermission("team:read"), async (_req, res, next) => {
  try {
    const members = await SuperAdminTeamMember.find()
      .populate("departmentId", "name")
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    return res.json({ success: true, data: members.map(serializeAdminTeamMember) });
  } catch (error) {
    return next(error);
  }
});

router.post("/team", requireSuperAdminPermission("team:write"), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(256),
    phone: z.string().trim().max(40).optional().default(""),
    departmentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    role: z.enum(SUPER_ADMIN_ROLES),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a valid name, email, password, and admin role." });
  }
  try {
    let departmentId = parsed.data.departmentId || null;
    let referralCode;
    if (parsed.data.role === "Affiliate Marketer") {
      const department = await ensureAffiliateDepartment(auditActor(req));
      departmentId = department._id;
      referralCode = await generateAffiliateReferralCode();
    } else if (departmentId) {
      const department = await SuperAdminDepartment.findOne({ _id: parsed.data.departmentId, active: true }).lean();
      if (!department) return res.status(400).json({ success: false, message: "Choose an active department." });
    }
    const member = await SuperAdminTeamMember.create({
      ...parsed.data,
      email: parsed.data.email.toLowerCase(),
      password: await hashPassword(parsed.data.password),
      departmentId,
      ...(referralCode ? { referralCode } : {}),
      createdByEmail: auditActor(req),
    });
    await member.populate("departmentId", "name");
    await appendAdminActivity(req, "team-member.created", "team-member", member._id, {
      name: member.name,
      email: member.email,
      role: member.role,
      departmentId: member.departmentId ? String(member.departmentId) : null,
    });
    return res.status(201).json({ success: true, data: serializeAdminTeamMember(member) });
  } catch (error) {
    return next(error);
  }
});

router.patch("/team/:id", requireSuperAdminPermission("team:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid admin team member." });
  }
  const parsed = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().email().max(254).optional(),
    phone: z.string().trim().max(40).optional(),
    password: z.string().min(8).max(256).optional(),
    departmentId: z.union([z.string().regex(/^[a-f\d]{24}$/i), z.literal("")]).optional(),
    role: z.enum(SUPER_ADMIN_ROLES).optional(),
    active: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Submit at least one valid admin team change." });
  }
  if (req.superAdminId === req.params.id &&
    (parsed.data.active === false || parsed.data.role !== undefined)) {
    return res.status(409).json({ success: false, message: "You cannot deactivate or change the role of your own admin account." });
  }
  try {
    if (parsed.data.departmentId) {
      const department = await SuperAdminDepartment.findOne({ _id: parsed.data.departmentId, active: true }).lean();
      if (!department) return res.status(400).json({ success: false, message: "Choose an active department." });
    }
    const member = await SuperAdminTeamMember.findById(req.params.id).select("+password");
    if (!member) return res.status(404).json({ success: false, message: "Admin team member not found." });
    const before = serializeAdminTeamMember(member);
    const nextRole = parsed.data.role || member.role;
    if (member.role === "Affiliate Marketer" && nextRole !== "Affiliate Marketer") {
      const hasReferrals = await User.exists({ referredByAffiliate: member._id });
      const hasCommissions = await AffiliateCommission.exists({ affiliate: member._id });
      if (hasReferrals || hasCommissions) {
        return res.status(409).json({
          success: false,
          message: "An affiliate with referral history cannot be changed to another role. Deactivate the member instead.",
        });
      }
      member.referralCode = undefined;
    }
    if (parsed.data.name !== undefined) member.name = parsed.data.name;
    if (parsed.data.email !== undefined) member.email = parsed.data.email.toLowerCase();
    if (parsed.data.phone !== undefined) member.phone = parsed.data.phone;
    if (nextRole === "Affiliate Marketer") {
      const department = await ensureAffiliateDepartment(auditActor(req));
      member.departmentId = department._id;
      if (!member.referralCode) member.referralCode = await generateAffiliateReferralCode();
    } else if (parsed.data.departmentId !== undefined) {
      member.departmentId = parsed.data.departmentId || null;
    }
    if (parsed.data.role !== undefined) member.role = parsed.data.role;
    if (parsed.data.active !== undefined) member.active = parsed.data.active;
    if (parsed.data.password !== undefined) member.password = await hashPassword(parsed.data.password);
    await member.save();
    await member.populate("departmentId", "name");
    await appendAdminActivity(req, "team-member.updated", "team-member", member._id, {
      before,
      after: serializeAdminTeamMember(member),
    });
    return res.json({ success: true, data: serializeAdminTeamMember(member) });
  } catch (error) {
    return next(error);
  }
});

router.get("/departments", requireSuperAdminPermission("team:read"), async (_req, res, next) => {
  try {
    const departments = await SuperAdminDepartment.find().sort({ name: 1, _id: 1 }).lean();
    return res.json({ success: true, data: departments.map(serializeDepartment) });
  } catch (error) {
    return next(error);
  }
});

router.post("/departments", requireSuperAdminPermission("team:write"), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional().default(""),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a department name and valid description." });
  }
  try {
    const department = await SuperAdminDepartment.create({
      ...parsed.data,
      nameKey: parsed.data.name.toLocaleLowerCase("en-US"),
      createdByEmail: auditActor(req),
    });
    await appendAdminActivity(req, "department.created", "department", department._id, {
      name: department.name,
    });
    return res.status(201).json({ success: true, data: serializeDepartment(department) });
  } catch (error) {
    return next(error);
  }
});

router.patch("/departments/:id", requireSuperAdminPermission("team:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid department." });
  }
  const parsed = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    active: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Submit a valid department change." });
  }
  try {
    const department = await SuperAdminDepartment.findById(req.params.id);
    if (!department) return res.status(404).json({ success: false, message: "Department not found." });
    if (parsed.data.name !== undefined) {
      department.name = parsed.data.name;
      department.nameKey = parsed.data.name.toLocaleLowerCase("en-US");
    }
    if (parsed.data.description !== undefined) department.description = parsed.data.description;
    if (parsed.data.active !== undefined) department.active = parsed.data.active;
    await department.save();
    await appendAdminActivity(req, "department.updated", "department", department._id, {
      name: department.name,
      active: department.active,
    });
    return res.json({ success: true, data: serializeDepartment(department) });
  } catch (error) {
    return next(error);
  }
});

router.get("/affiliates", requireSuperAdminPermission("affiliate:read"), async (req, res, next) => {
  try {
    const filter = { role: "Affiliate Marketer" };
    if (req.superAdminRole === "Affiliate Marketer") {
      filter._id = req.superAdminId;
    }
    const members = await SuperAdminTeamMember.find(filter)
      .populate("departmentId", "name")
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    const ids = members.map((member) => member._id);
    const [referralStats, commissionStats] = ids.length
      ? await Promise.all([
        User.aggregate([
          { $match: { referredByAffiliate: { $in: ids } } },
          {
            $group: {
              _id: "$referredByAffiliate",
              total: { $sum: 1 },
              active: {
                $sum: {
                  $cond: [{ $eq: [{ $ifNull: ["$accountStatus", "Active"] }, "Active"] }, 1, 0],
                },
              },
            },
          },
        ]),
        AffiliateCommission.aggregate([
          { $match: { affiliate: { $in: ids } } },
          {
            $group: {
              _id: "$affiliate",
              earnedPaise: { $sum: "$amountPaise" },
              pendingPaise: { $sum: { $cond: [{ $eq: ["$status", "Pending"] }, "$amountPaise", 0] } },
              paidPaise: { $sum: { $cond: [{ $eq: ["$status", "Paid"] }, "$amountPaise", 0] } },
              commissionCount: { $sum: 1 },
            },
          },
        ]),
      ])
      : [[], []];
    const referralsByAffiliate = new Map(referralStats.map((item) => [String(item._id), item]));
    const commissionsByAffiliate = new Map(commissionStats.map((item) => [String(item._id), item]));
    const data = members.map((member) => {
      const referral = referralsByAffiliate.get(String(member._id));
      const commissions = commissionsByAffiliate.get(String(member._id));
      return {
        ...serializeAdminTeamMember(member),
        referredCustomers: referral?.total || 0,
        activeCustomers: referral?.active || 0,
        inactiveCustomers: (referral?.total || 0) - (referral?.active || 0),
        totalCommissionPaise: commissions?.earnedPaise || 0,
        pendingCommissionPaise: commissions?.pendingPaise || 0,
        paidCommissionPaise: commissions?.paidPaise || 0,
        commissionCount: commissions?.commissionCount || 0,
      };
    });
    const totals = data.reduce((result, affiliate) => ({
      affiliates: result.affiliates + 1,
      activeAffiliates: result.activeAffiliates + (affiliate.active ? 1 : 0),
      referredCustomers: result.referredCustomers + affiliate.referredCustomers,
      activeCustomers: result.activeCustomers + affiliate.activeCustomers,
      inactiveCustomers: result.inactiveCustomers + affiliate.inactiveCustomers,
      totalCommissionPaise: result.totalCommissionPaise + affiliate.totalCommissionPaise,
      pendingCommissionPaise: result.pendingCommissionPaise + affiliate.pendingCommissionPaise,
      paidCommissionPaise: result.paidCommissionPaise + affiliate.paidCommissionPaise,
    }), {
      affiliates: 0,
      activeAffiliates: 0,
      referredCustomers: 0,
      activeCustomers: 0,
      inactiveCustomers: 0,
      totalCommissionPaise: 0,
      pendingCommissionPaise: 0,
      paidCommissionPaise: 0,
    });
    return res.json({ success: true, data, totals });
  } catch (error) {
    return next(error);
  }
});

router.get("/affiliates/:id/history", requireSuperAdminPermission("affiliate:read"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid affiliate." });
  }
  const parsed = z.object({
    type: z.enum(["referrals", "commissions"]),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid affiliate history filters." });
  if (req.superAdminRole === "Affiliate Marketer" && req.superAdminId !== req.params.id) {
    return res.status(403).json({ success: false, message: "You can only view your own affiliate history." });
  }
  try {
    const affiliate = await SuperAdminTeamMember.findOne({
      _id: req.params.id,
      role: "Affiliate Marketer",
    }).select("_id");
    if (!affiliate) return res.status(404).json({ success: false, message: "Affiliate member not found." });
    const { type, page, limit } = parsed.data;
    if (type === "referrals") {
      const filter = { referredByAffiliate: affiliate._id };
      const [users, total] = await Promise.all([
        User.find(filter)
          .select("name businessName email accountStatus createdAt referredAt referralCode")
          .sort({ referredAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        User.countDocuments(filter),
      ]);
      return res.json({
        success: true,
        data: users.map((user) => ({
          id: String(user._id),
          name: user.name,
          businessName: user.businessName,
          email: user.email,
          status: (user.accountStatus || "Active") === "Active" ? "Active" : "Inactive",
          registeredAt: user.createdAt,
          referredAt: user.referredAt,
          referralCode: user.referralCode,
        })),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    }
    const filter = { affiliate: affiliate._id };
    const [commissions, total] = await Promise.all([
      AffiliateCommission.find(filter)
        .populate("referredUser", "name businessName email")
        .populate("platformPayment", "transactionId amountPaise status paidAt")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AffiliateCommission.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: commissions.map((commission) => ({
        id: String(commission._id),
        amountPaise: commission.amountPaise,
        paymentAmountPaise: commission.paymentAmountPaise,
        commissionType: commission.commissionType,
        commissionRateBps: commission.commissionRateBps,
        commissionAmountPaise: commission.commissionAmountPaise,
        status: commission.status,
        paidAt: commission.paidAt,
        payoutReference: commission.payoutReference,
        createdAt: commission.createdAt,
        customer: commission.referredUser ? {
          name: commission.referredUser.name,
          businessName: commission.referredUser.businessName,
          email: commission.referredUser.email,
        } : null,
        payment: commission.platformPayment ? {
          transactionId: commission.platformPayment.transactionId,
          amountPaise: commission.platformPayment.amountPaise,
          status: commission.platformPayment.status,
          paidAt: commission.platformPayment.paidAt,
        } : null,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/affiliates/:id", requireSuperAdminPermission("affiliate:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid affiliate." });
  }
  const parsed = z.object({
    active: z.boolean().optional(),
    commissionType: z.enum(["percentage", "fixed"]).optional(),
    commissionRateBps: z.number().int().min(0).max(10000).optional(),
    commissionAmountPaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Submit a valid affiliate status or commission change." });
  }
  const hasCommissionChange = parsed.data.commissionType !== undefined;
  if (hasCommissionChange &&
    ((parsed.data.commissionType === "percentage" && parsed.data.commissionRateBps === undefined) ||
      (parsed.data.commissionType === "fixed" && parsed.data.commissionAmountPaise === undefined))) {
    return res.status(400).json({ success: false, message: "Enter the commission rate or fixed commission amount." });
  }
  if (!hasCommissionChange &&
    (parsed.data.commissionRateBps !== undefined || parsed.data.commissionAmountPaise !== undefined)) {
    return res.status(400).json({ success: false, message: "Select a commission type when changing the commission rate." });
  }
  try {
    const affiliate = await SuperAdminTeamMember.findOne({
      _id: req.params.id,
      role: "Affiliate Marketer",
    }).populate("departmentId", "name");
    if (!affiliate) return res.status(404).json({ success: false, message: "Affiliate member not found." });
    const before = serializeAdminTeamMember(affiliate);
    if (parsed.data.active !== undefined) affiliate.active = parsed.data.active;
    if (hasCommissionChange) {
      affiliate.commissionType = parsed.data.commissionType;
      affiliate.commissionRateBps = parsed.data.commissionType === "percentage"
        ? parsed.data.commissionRateBps
        : 0;
      affiliate.commissionAmountPaise = parsed.data.commissionType === "fixed"
        ? parsed.data.commissionAmountPaise
        : 0;
    }
    await affiliate.save();
    await appendAdminActivity(req, "affiliate.updated", "affiliate", affiliate._id, {
      before,
      after: serializeAdminTeamMember(affiliate),
    });
    return res.json({ success: true, data: serializeAdminTeamMember(affiliate) });
  } catch (error) {
    return next(error);
  }
});

router.patch("/affiliate-commissions/:id", requireSuperAdminPermission("affiliate:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid affiliate commission." });
  }
  const parsed = z.object({
    status: z.enum(["Pending", "Paid"]).optional(),
    payoutReference: z.string().trim().max(120).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Submit a valid commission status or payout reference." });
  }
  try {
    const commission = await AffiliateCommission.findById(req.params.id);
    if (!commission) return res.status(404).json({ success: false, message: "Affiliate commission not found." });
    const before = {
      status: commission.status,
      paidAt: commission.paidAt,
      payoutReference: commission.payoutReference,
    };
    if (parsed.data.status !== undefined) {
      commission.status = parsed.data.status;
      commission.paidAt = parsed.data.status === "Paid" ? (commission.paidAt || new Date()) : null;
      if (parsed.data.status === "Pending") commission.payoutReference = "";
    }
    if (parsed.data.payoutReference !== undefined) commission.payoutReference = parsed.data.payoutReference;
    await commission.save();
    await appendAdminActivity(req, "affiliate-commission.updated", "affiliate-commission", commission._id, {
      before,
      after: {
        status: commission.status,
        paidAt: commission.paidAt,
        payoutReference: commission.payoutReference,
      },
    });
    return res.json({
      success: true,
      data: {
        id: String(commission._id),
        status: commission.status,
        paidAt: commission.paidAt,
        payoutReference: commission.payoutReference,
      },
    });
  } catch (error) {
    return next(error);
  }
});

async function serializePlatformUsers(users) {
  if (!users.length) return [];
  const userIds = users.map((user) => user._id);
  const memberships = await Staff.find({ user: { $in: userIds } })
    .select("user shop active")
    .lean();
  const shopIds = [...new Set(memberships.map((membership) => String(membership.shop)))];
  const shops = await Shop.find({ _id: { $in: shopIds } })
    .select("name businessType accountStatus archivedAt owner subscriptionPlan")
    .lean();
  const shopsById = new Map(shops.map((shop) => [String(shop._id), shop]));
  const membershipsByUser = new Map();
  for (const membership of memberships) {
    const company = shopsById.get(String(membership.shop));
    if (!company) continue;
    const list = membershipsByUser.get(String(membership.user)) || [];
    list.push({
      id: String(company._id),
      name: company.name,
      businessType: company.businessType,
      accountStatus: company.archivedAt ? "Archived" : company.accountStatus,
      subscriptionPlan: company.subscriptionPlan,
      membershipActive: membership.active,
    });
    membershipsByUser.set(String(membership.user), list);
  }
  return users.map((user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    businessName: user.businessName,
    role: user.role,
    accountStatus: user.accountStatus || "Active",
    blockedAt: user.blockedAt || null,
    blockedReason: user.blockedReason || "",
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    businesses: membershipsByUser.get(String(user._id)) || [],
  }));
}

const userListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional().default(""),
  status: z.enum(["Active", "Blocked"]).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
});

router.get("/users", requireSuperAdminPermission("users:read"), async (req, res, next) => {
  const parsed = userListSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid user filters." });
  const { page, limit, search, status, from, to } = parsed.data;
  if (from && to && from > to) return res.status(400).json({ success: false, message: "Start date must be on or before end date." });

  const filter = {};
  const conditions = [];
  if (status === "Blocked") filter.accountStatus = "Blocked";
  if (status === "Active") conditions.push({ $or: [{ accountStatus: "Active" }, { accountStatus: { $exists: false } }] });
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    conditions.push({ $or: [{ name: pattern }, { email: pattern }, { phone: pattern }, { businessName: pattern }] });
  }
  if (from || to) {
    const createdAt = {};
    if (from) createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
    conditions.push({ createdAt });
  }
  if (conditions.length) filter.$and = conditions;

  try {
    const [users, total] = await Promise.all([
      User.find(filter)
        .select("name email phone businessName role accountStatus blockedAt blockedReason createdAt lastLoginAt")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: await serializePlatformUsers(users),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/users/:id", requireSuperAdminPermission("users:read"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid user account." });
  }
  try {
    const user = await User.findById(req.params.id)
      .select("name email phone businessName role accountStatus blockedAt blockedReason createdAt lastLoginAt")
      .lean();
    if (!user) return res.status(404).json({ success: false, message: "User account not found." });
    return res.json({ success: true, data: (await serializePlatformUsers([user]))[0] });
  } catch (error) {
    return next(error);
  }
});

router.patch("/users/:id/status", requireSuperAdminPermission("users:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid user account." });
  }
  const parsed = z.object({
    accountStatus: z.enum(["Active", "Blocked"]),
    reason: z.string().trim().max(500).optional().default(""),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Choose a valid user account status." });
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: "User account not found." });
    const before = { accountStatus: user.accountStatus || "Active", blockedReason: user.blockedReason || "" };
    user.accountStatus = parsed.data.accountStatus;
    user.blockedAt = parsed.data.accountStatus === "Blocked" ? new Date() : null;
    user.blockedReason = parsed.data.accountStatus === "Blocked" ? parsed.data.reason : "";
    await user.save();
    await appendAdminActivity(req, "user.status-changed", "user", user._id, {
      before,
      after: { accountStatus: user.accountStatus, blockedReason: user.blockedReason },
    });
    return res.json({
      success: true,
      data: (await serializePlatformUsers([user.toObject()]))[0],
    });
  } catch (error) {
    return next(error);
  }
});

const subscriptionPlanSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional().default(""),
  pricePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  durationDays: z.number().int().min(1).max(3660),
  features: z.array(z.string().trim().min(1).max(120)).max(12).optional().default([]),
  active: z.boolean().optional().default(true),
});

router.get("/plans", requireSuperAdminPermission("plans:read"), async (_req, res, next) => {
  try {
    const data = await SubscriptionPlan.find().sort({ createdAt: -1 }).lean();
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

router.post("/plans", requireSuperAdminPermission("plans:write"), async (req, res, next) => {
  const parsed = subscriptionPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a plan name, valid price, duration, and features." });
  }
  try {
    const plan = await SubscriptionPlan.create(parsed.data);
    return res.status(201).json({ success: true, data: plan });
  } catch (error) {
    return next(error);
  }
});

router.patch("/plans/:id", requireSuperAdminPermission("plans:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid subscription plan." });
  }
  const parsed = subscriptionPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a plan name, valid price, duration, and features." });
  }
  try {
    const plan = await SubscriptionPlan.findByIdAndUpdate(
      req.params.id,
      { $set: parsed.data },
      { returnDocument: "after", runValidators: true },
    ).lean();
    if (!plan) return res.status(404).json({ success: false, message: "Subscription plan not found." });
    return res.json({ success: true, data: plan });
  } catch (error) {
    return next(error);
  }
});

router.get("/dashboard", requireSuperAdminPermission("dashboard:read"), async (_req, res, next) => {
  try {
    const now = new Date();
    const inactiveBefore = new Date(now.getTime() - INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const upcomingLimit = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const activeAccount = { archivedAt: null, accountStatus: { $ne: "Suspended" } };
    const availableAccount = { archivedAt: null };
    const nonFreeSubscription = { subscriptionPlan: { $nin: ["Free"] } };
    const [
      totalCompanies,
      activeCompanies,
      inactiveCompanies,
      suspendedCompanies,
      archivedCompanies,
      newCompaniesToday,
      premiumCompanies,
      paidCompanies,
      unpaidCompanies,
      notRequiredCompanies,
      totalUsers,
      activeUsers,
      inactiveUsers,
      blockedUsers,
      totalSubscriptions,
      activeSubscriptions,
      expiredSubscriptions,
      upcomingExpirations,
      revenueTotals,
      monthlyRevenueTotals,
      userGrowth,
      revenueByMonth,
      recentUsers,
      recentPayments,
      newRegistrationsToday,
      pendingPayments,
      todayFollowUps,
      teamMembers,
      teamFollowUpCounts,
    ] = await Promise.all([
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
      Shop.countDocuments({ ...availableAccount, paymentStatus: "Unpaid" }),
      Shop.countDocuments({ ...availableAccount, paymentStatus: "Not required" }),
      User.countDocuments(),
      User.countDocuments({ accountStatus: { $ne: "Blocked" }, lastLoginAt: { $gte: inactiveBefore } }),
      User.countDocuments({
        accountStatus: { $ne: "Blocked" },
        $or: [{ lastLoginAt: { $lt: inactiveBefore } }, { lastLoginAt: null }],
      }),
      User.countDocuments({ accountStatus: "Blocked" }),
      Shop.countDocuments({ ...availableAccount, ...nonFreeSubscription }),
      Shop.countDocuments({
        ...activeAccount,
        ...nonFreeSubscription,
        $or: [{ subscriptionExpiresAt: null }, { subscriptionExpiresAt: { $gte: now } }],
      }),
      Shop.countDocuments({ ...availableAccount, ...nonFreeSubscription, subscriptionExpiresAt: { $lt: now } }),
      Shop.countDocuments({
        ...activeAccount,
        ...nonFreeSubscription,
        subscriptionExpiresAt: { $gte: now, $lte: upcomingLimit },
      }),
      PlatformPayment.aggregate([
        { $match: { status: "Successful" } },
        { $group: { _id: null, totalPaise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
      ]),
      PlatformPayment.aggregate([
        { $match: { status: "Successful", paidAt: { $gte: monthStart, $lte: now } } },
        { $group: { _id: null, totalPaise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
      ]),
      User.aggregate([
        { $match: { createdAt: { $gte: sixMonthsAgo } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      PlatformPayment.aggregate([
        { $match: { status: "Successful", paidAt: { $gte: sixMonthsAgo, $lte: now } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } }, totalPaise: { $sum: "$amountPaise" } } },
        { $sort: { _id: 1 } },
      ]),
      User.find().select("name email phone createdAt accountStatus").sort({ createdAt: -1 }).limit(5).lean(),
      PlatformPayment.find().populate("user", "name email").populate("shop", "name")
        .sort({ createdAt: -1 }).limit(5).lean(),
      User.countDocuments({ createdAt: { $gte: today, $lt: tomorrow } }),
      PlatformPayment.countDocuments({ status: "Pending" }),
      SuperAdminFollowUp.countDocuments({ dueAt: { $gte: today, $lt: tomorrow }, status: { $ne: "Cancelled" } }),
      SuperAdminTeamMember.find().select("name role active").sort({ name: 1, _id: 1 }).lean(),
      SuperAdminFollowUp.aggregate([
        {
          $group: {
            _id: "$assignedTo",
            totalFollowUps: { $sum: 1 },
            completedFollowUps: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
            pendingFollowUps: { $sum: { $cond: [{ $eq: ["$status", "Pending"] }, 1, 0] } },
            overdueFollowUps: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$status", "Pending"] }, { $lt: ["$dueAt", now] }] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
    ]);
    const followUpCountsByMember = new Map(teamFollowUpCounts.map((entry) => [String(entry._id), entry]));
    const totalRevenuePaise = revenueTotals[0]?.totalPaise || 0;
    const monthlyRevenuePaise = monthlyRevenueTotals[0]?.totalPaise || 0;
    const data = {
        totalCompanies,
        activeCompanies,
        inactiveCompanies,
        suspendedCompanies,
        archivedCompanies,
        newCompaniesToday,
        premiumCompanies,
        freeCompanies: totalCompanies - premiumCompanies,
        paidCompanies,
        unpaidCompanies,
        notRequiredCompanies,
        totalUsers,
        activeUsers,
        inactiveUsers,
        blockedUsers,
        newRegistrationsToday,
        pendingPayments,
        todayFollowUps,
        teamPerformance: teamMembers.map((member) => {
          const counts = followUpCountsByMember.get(String(member._id));
          return {
            id: String(member._id),
            name: member.name,
            role: member.role,
            active: member.active,
            totalFollowUps: counts?.totalFollowUps || 0,
            completedFollowUps: counts?.completedFollowUps || 0,
            pendingFollowUps: counts?.pendingFollowUps || 0,
            overdueFollowUps: counts?.overdueFollowUps || 0,
          };
        }),
        totalSubscriptions,
        activeSubscriptions,
        expiredSubscriptions,
        upcomingExpirations,
        totalRevenuePaise,
        monthlyRevenuePaise,
        successfulPayments: revenueTotals[0]?.count || 0,
        monthlySuccessfulPayments: monthlyRevenueTotals[0]?.count || 0,
        userGrowth,
        revenueByMonth,
        recentUsers: recentUsers.map((user) => ({
          id: String(user._id),
          name: user.name,
          email: user.email,
          phone: user.phone,
          accountStatus: user.accountStatus || "Active",
          createdAt: user.createdAt,
        })),
        recentPayments: recentPayments.map((payment) => ({
          id: String(payment._id),
          transactionId: payment.transactionId,
          amountPaise: payment.amountPaise,
          status: payment.status,
          paidAt: payment.paidAt,
          user: payment.user,
          shop: payment.shop,
        })),
        inactiveAfterDays: INACTIVE_AFTER_DAYS,
    };
    if (!hasSuperAdminPermission(_req.superAdminRole, "finance:read")) {
      delete data.totalRevenuePaise;
      delete data.monthlyRevenuePaise;
      delete data.successfulPayments;
      delete data.monthlySuccessfulPayments;
      delete data.revenueByMonth;
      delete data.recentPayments;
    }
    if (!hasSuperAdminPermission(_req.superAdminRole, "payments:read")) {
      delete data.pendingPayments;
    }
    if (!hasSuperAdminPermission(_req.superAdminRole, "subscriptions:read")) {
      delete data.premiumCompanies;
      delete data.freeCompanies;
      delete data.paidCompanies;
      delete data.unpaidCompanies;
      delete data.notRequiredCompanies;
      delete data.totalSubscriptions;
      delete data.activeSubscriptions;
      delete data.expiredSubscriptions;
      delete data.upcomingExpirations;
    }
    if (!hasSuperAdminPermission(_req.superAdminRole, "followups:read")) {
      delete data.todayFollowUps;
    }
    if (!hasSuperAdminPermission(_req.superAdminRole, "team:read")) {
      delete data.teamPerformance;
    }
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

router.get("/owners", requireSuperAdminPermission("companies:write"), async (req, res, next) => {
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

router.post("/companies", requireSuperAdminPermission("companies:write"), async (req, res, next) => {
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

router.get("/companies", requireSuperAdminPermission("companies:read"), async (req, res, next) => {
  const schema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional().default(""),
    activity: z.enum(["Active", "Inactive"]).optional(),
    plan: z.string().trim().min(1).max(80).optional(),
    businessType: z.enum(BUSINESS_TYPES).optional(),
    payment: z.enum(["Paid", "Unpaid", "Not required"]).optional(),
    subscriptionStatus: z.enum(["active", "expired", "upcoming"]).optional(),
    status: z.enum(["Active", "Suspended", "Archived"]).optional(),
  });
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid company filters." });

  try {
    const { page, limit, search, activity, plan, businessType, payment, subscriptionStatus, status } = parsed.data;
    const filter = {};
    const conditions = [];
    if (plan) filter.subscriptionPlan = plan;
    if (businessType) filter.businessType = businessType;
    if (payment) filter.paymentStatus = payment;
    if (subscriptionStatus) {
      const now = new Date();
      const upcomingLimit = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      conditions.push({ subscriptionPlan: { $nin: ["Free"] } });
      if (subscriptionStatus === "active") {
        conditions.push({ $or: [{ subscriptionExpiresAt: null }, { subscriptionExpiresAt: { $gte: now } }] });
      } else if (subscriptionStatus === "expired") {
        conditions.push({ subscriptionExpiresAt: { $lt: now } });
      } else {
        conditions.push({ subscriptionExpiresAt: { $gte: now, $lte: upcomingLimit } });
      }
    }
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

router.get("/audit-logs", requireSuperAdminPermission("activity:read"), async (req, res, next) => {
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

router.get("/admin-activity", requireSuperAdminPermission("activity:read"), async (req, res, next) => {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid admin activity filters." });
  try {
    const { page, limit } = parsed.data;
    const [data, total] = await Promise.all([
      AdminActivityLog.find()
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AdminActivityLog.countDocuments(),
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

router.patch("/companies/:id/status", requireSuperAdminPermission("companies:write"), async (req, res, next) => {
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

router.post("/companies/:id/archive", requireSuperAdminPermission("companies:write"), async (req, res, next) => {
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

router.post("/companies/:id/restore", requireSuperAdminPermission("companies:write"), async (req, res, next) => {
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

router.get("/companies/:id", requireSuperAdminPermission("companies:read"), async (req, res, next) => {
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

router.get("/companies/:id/users", requireSuperAdminPermission("users:read"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  try {
    const shop = await Shop.findById(req.params.id).select("_id").lean();
    if (!shop) return res.status(404).json({ success: false, message: "Company not found." });
    const memberships = await Staff.find({ shop: shop._id })
      .populate("user", "name email phone createdAt lastLoginAt")
      .sort({ createdAt: 1 })
      .lean();
    return res.json({
      success: true,
      data: memberships.filter((item) => item.user).map((item) => serializeMember(item, item.user)),
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/companies/:id/users/candidates", requireSuperAdminPermission("users:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const parsed = z.object({ search: z.string().trim().min(2).max(120) }).safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter at least two characters to search existing users." });
  }
  try {
    const shop = await Shop.findById(req.params.id).select("_id").lean();
    if (!shop) return res.status(404).json({ success: false, message: "Company not found." });
    const existingUserIds = await Staff.distinct("user", { shop: shop._id });
    const escaped = parsed.data.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    const candidates = await User.find({
      _id: { $nin: existingUserIds },
      $or: [{ name: pattern }, { email: pattern }, { phone: pattern }],
    })
      .select("name email phone")
      .sort({ name: 1, _id: 1 })
      .limit(20)
      .lean();
    return res.json({
      success: true,
      data: candidates.map((user) => ({
        id: String(user._id),
        name: user.name,
        email: user.email,
        phone: user.phone,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/companies/:id/users", requireSuperAdminPermission("users:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const permissionSchema = z.object({
    customers: z.boolean(),
    transactions: z.boolean(),
    inventory: z.boolean(),
    reports: z.boolean(),
    settings: z.boolean(),
  }).strict();
  const parsed = z.object({
    userId: z.string().refine(mongoose.isValidObjectId, "Invalid user ID."),
    role: z.enum(["Manager", "Staff"]),
    department: z.string().trim().min(1).max(80).default("General"),
    permissions: permissionSchema.optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Choose an existing user, valid membership role, and department." });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let response;
    let companyNotFound = false;
    let userNotFound = false;
    let alreadyMember = false;
    await session.withTransaction(async () => {
      const shop = await Shop.findById(req.params.id).session(session);
      if (!shop) {
        companyNotFound = true;
        return;
      }
      const user = await User.findById(parsed.data.userId)
        .select("name email phone lastLoginAt")
        .session(session)
        .lean();
      if (!user) {
        userNotFound = true;
        return;
      }
      const existing = await Staff.findOne({ shop: shop._id, user: user._id }).session(session);
      if (existing) {
        alreadyMember = true;
        return;
      }
      const membership = await Staff.create([{
        shop: shop._id,
        user: user._id,
        role: parsed.data.role,
        department: parsed.data.department,
        active: true,
        permissions: parsed.data.permissions || defaultMemberPermissions(parsed.data.role),
      }], { session });
      shop.updatedAt = new Date();
      await shop.save({ session });
      const member = serializeMember(membership[0], user);
      await appendAudit(req, session, "member.added", null, memberAuditState(membership[0], user), shop);
      response = member;
    });
    if (companyNotFound) return res.status(404).json({ success: false, message: "Company not found." });
    if (userNotFound) return res.status(404).json({ success: false, message: "User account not found." });
    if (alreadyMember) return res.status(409).json({ success: false, message: "This user already has a membership in the selected company. Reactivate it from the directory if needed." });
    return res.status(201).json({ success: true, data: response });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.patch("/companies/:id/users/:userId", requireSuperAdminPermission("users:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.userId)) {
    return res.status(400).json({ success: false, message: "Invalid company or user ID." });
  }
  const parsed = z.object({
    role: z.enum(["Owner", "Manager", "Staff"]).optional(),
    department: z.string().trim().min(1).max(80).optional(),
    active: z.boolean().optional(),
    permissions: z.object({
      customers: z.boolean(),
      transactions: z.boolean(),
      inventory: z.boolean(),
      reports: z.boolean(),
      settings: z.boolean(),
    }).strict().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Submit at least one valid membership change." });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let response;
    let companyNotFound = false;
    let memberNotFound = false;
    let lastActiveOwner = false;
    await session.withTransaction(async () => {
      const shop = await Shop.findById(req.params.id).session(session);
      if (!shop) {
        companyNotFound = true;
        return;
      }
      const membership = await Staff.findOne({
        shop: shop._id,
        user: req.params.userId,
      }).session(session);
      if (!membership) {
        memberNotFound = true;
        return;
      }
      const user = await User.findById(membership.user)
        .select("name email phone lastLoginAt")
        .session(session)
        .lean();
      if (!user) {
        memberNotFound = true;
        return;
      }

      const updates = parsed.data;
      const nextRole = updates.role || membership.role;
      const nextActive = updates.active ?? membership.active;
      if (membership.role === "Owner" && membership.active &&
        (nextRole !== "Owner" || !nextActive)) {
        const remainingOwners = await Staff.countDocuments({
          shop: shop._id,
          role: "Owner",
          active: true,
          _id: { $ne: membership._id },
        }).session(session);
        if (remainingOwners === 0) {
          lastActiveOwner = true;
          return;
        }
      }

      const before = memberAuditState(membership, user);
      if (updates.role) membership.role = updates.role;
      if (updates.department !== undefined) membership.department = updates.department;
      if (updates.active !== undefined) membership.active = updates.active;
      if (updates.permissions) membership.permissions = updates.permissions;
      await membership.save({ session });
      shop.updatedAt = new Date();
      await shop.save({ session });
      const member = serializeMember(membership, user);
      await appendAudit(req, session, "member.updated", before, memberAuditState(membership, user), shop);
      response = member;
    });
    if (companyNotFound) return res.status(404).json({ success: false, message: "Company not found." });
    if (memberNotFound) return res.status(404).json({ success: false, message: "Company membership not found." });
    if (lastActiveOwner) return res.status(409).json({ success: false, message: "The company must retain at least one active Owner." });
    return res.json({ success: true, data: response });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.patch("/companies/:id/subscription", requireSuperAdminPermission("subscriptions:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid company ID." });
  }
  const schema = z.object({
    subscriptionPlan: z.string().trim().min(1).max(80),
    subscriptionPlanId: z.string().refine(mongoose.isValidObjectId).or(z.literal("")).optional().default(""),
    paymentStatus: z.enum(["Paid", "Unpaid", "Not required"]),
    subscriptionStartedAt: z.string().date().or(z.literal("")).nullable(),
    subscriptionExpiresAt: z.string().date().or(z.literal("")).nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid plan, payment status, and subscription dates." });

  const { subscriptionPlanId, paymentStatus, subscriptionStartedAt, subscriptionExpiresAt } = parsed.data;
  const startedAt = subscriptionStartedAt ? new Date(`${subscriptionStartedAt}T00:00:00.000Z`) : null;
  const expiresAt = subscriptionExpiresAt ? new Date(`${subscriptionExpiresAt}T23:59:59.999Z`) : null;
  if (startedAt && expiresAt && expiresAt < startedAt) {
    return res.status(400).json({ success: false, message: "Subscription expiry must be on or after the start date." });
  }
  let selectedPlan = null;
  if (subscriptionPlanId) {
    selectedPlan = await SubscriptionPlan.findById(subscriptionPlanId).lean();
    if (!selectedPlan) return res.status(404).json({ success: false, message: "Subscription plan not found." });
  } else if (!["Free", "Premium"].includes(parsed.data.subscriptionPlan)) {
    return res.status(400).json({ success: false, message: "Choose a configured subscription plan." });
  }
  const subscriptionPlan = selectedPlan?.name || parsed.data.subscriptionPlan;
  if (selectedPlan && selectedPlan.pricePaise === 0 && paymentStatus !== "Not required") {
    return res.status(400).json({ success: false, message: "A free plan must be marked as not requiring payment." });
  }
  if (selectedPlan && selectedPlan.pricePaise > 0 && paymentStatus === "Not required") {
    return res.status(400).json({ success: false, message: "A paid plan cannot be marked as not requiring payment." });
  }
  if (subscriptionPlan === "Free" && paymentStatus === "Paid") {
    return res.status(400).json({ success: false, message: "A free plan cannot be marked as paid." });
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
      company.subscriptionPlanId = selectedPlan?._id || null;
      company.subscriptionPricePaise = selectedPlan?.pricePaise || 0;
      company.subscriptionDurationDays = selectedPlan?.durationDays || null;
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

router.get("/payments", requireSuperAdminPermission("payments:read"), async (req, res, next) => {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["Successful", "Pending", "Failed"]).optional(),
    search: z.string().trim().max(120).optional().default(""),
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid payment filters." });
  const { page, limit, status, search, from, to } = parsed.data;
  if (from && to && from > to) return res.status(400).json({ success: false, message: "Start date must be on or before end date." });

  const filter = {};
  const conditions = [];
  if (status) filter.status = status;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    conditions.push({ $or: [{ transactionId: pattern }, { notes: pattern }] });
  }
  if (from || to) {
    const paidAt = {};
    if (from) paidAt.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) paidAt.$lte = new Date(`${to}T23:59:59.999Z`);
    conditions.push({ paidAt });
  }
  if (conditions.length) filter.$and = conditions;

  try {
    const [payments, total] = await Promise.all([
      PlatformPayment.find(filter)
        .populate("user", "name email phone")
        .populate("shop", "name businessType")
        .sort({ paidAt: -1, createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      PlatformPayment.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: payments,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      note: "Payment records are entered from verified external receipts; this portal does not process or refund payments.",
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/payments", requireSuperAdminPermission("payments:write"), async (req, res, next) => {
  const parsed = z.object({
    transactionId: z.string().trim().min(1).max(120),
    userId: z.string().refine(mongoose.isValidObjectId),
    shopId: z.string().refine(mongoose.isValidObjectId),
    amountPaise: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    method: z.enum(["Cash", "UPI", "Bank", "Card", "Other"]),
    status: z.enum(["Successful", "Pending", "Failed"]),
    paidAt: z.string().datetime().nullable().optional(),
    notes: z.string().trim().max(500).optional().default(""),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: "Enter a valid external transaction ID, user, business, amount, method, and status." });
  }

  let session;
  try {
    session = await mongoose.startSession();
    let paymentId;
    let missingUser = false;
    let missingShop = false;
    let unrelatedAccount = false;
    await session.withTransaction(async () => {
      const [user, shop] = await Promise.all([
        User.findById(parsed.data.userId).session(session).lean(),
        Shop.findById(parsed.data.shopId).session(session),
      ]);
      if (!user) {
        missingUser = true;
        return;
      }
      if (!shop) {
        missingShop = true;
        return;
      }
      const isOwner = String(shop.owner) === String(user._id);
      const membership = isOwner ? null : await Staff.findOne({
        shop: shop._id,
        user: user._id,
        active: true,
      }).session(session);
      if (!isOwner && !membership) {
        unrelatedAccount = true;
        return;
      }
      const [payment] = await PlatformPayment.create([{
        ...parsed.data,
        user: user._id,
        shop: shop._id,
        paidAt: parsed.data.paidAt ? new Date(parsed.data.paidAt) : null,
        createdByEmail: auditActor(req),
      }], { session });
      if (payment.status === "Successful") {
        shop.paymentStatus = "Paid";
        await shop.save({ session });
        if (user.referredByAffiliate) {
          const affiliate = await SuperAdminTeamMember.findOne({
            _id: user.referredByAffiliate,
            role: "Affiliate Marketer",
          }).session(session);
          if (affiliate) {
            const commissionPaise = calculateAffiliateCommission(payment.amountPaise, affiliate);
            if (commissionPaise > 0) {
              await AffiliateCommission.create([{
                affiliate: affiliate._id,
                referredUser: user._id,
                platformPayment: payment._id,
                amountPaise: commissionPaise,
                paymentAmountPaise: payment.amountPaise,
                commissionType: affiliate.commissionType,
                commissionRateBps: affiliate.commissionType === "percentage"
                  ? affiliate.commissionRateBps
                  : null,
                commissionAmountPaise: affiliate.commissionType === "fixed"
                  ? affiliate.commissionAmountPaise
                  : null,
                createdByEmail: auditActor(req),
              }], { session });
            }
          }
        }
      }
      await AdminActivityLog.create([{
        actorId: req.superAdminId || null,
        actorEmail: auditActor(req),
        action: "platform-payment.recorded",
        resource: "platform-payment",
        resourceId: String(payment._id),
        details: {
          transactionId: payment.transactionId,
          amountPaise: payment.amountPaise,
          status: payment.status,
          shopId: String(shop._id),
        },
      }], { session });
      paymentId = payment._id;
    });
    if (missingUser) return res.status(404).json({ success: false, message: "User account not found." });
    if (missingShop) return res.status(404).json({ success: false, message: "Business not found." });
    if (unrelatedAccount) return res.status(400).json({ success: false, message: "The selected user is not associated with this business." });
    const payment = await PlatformPayment.findById(paymentId)
      .populate("user", "name email phone")
      .populate("shop", "name businessType")
      .lean();
    return res.status(201).json({ success: true, data: payment });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
});

router.get("/reports/summary", requireSuperAdminPermission("reports:read"), async (req, res, next) => {
  const parsed = z.object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter valid report dates." });
  const now = new Date();
  const from = parsed.data.from
    ? new Date(`${parsed.data.from}T00:00:00.000Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const to = parsed.data.to ? new Date(`${parsed.data.to}T23:59:59.999Z`) : now;
  if (from > to) return res.status(400).json({ success: false, message: "Start date must be on or before end date." });
  const range = { $gte: from, $lte: to };

  try {
    const [
      registrations,
      businesses,
      paymentSummary,
      userGrowth,
      businessGrowth,
      revenueByMonth,
      subscriptionsByPlan,
    ] = await Promise.all([
      User.countDocuments({ createdAt: range }),
      Shop.countDocuments({ createdAt: range }),
      PlatformPayment.aggregate([
        { $match: { status: "Successful", paidAt: range } },
        { $group: { _id: null, amountPaise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
      ]),
      User.aggregate([
        { $match: { createdAt: range } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Shop.aggregate([
        { $match: { createdAt: range } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      PlatformPayment.aggregate([
        { $match: { status: "Successful", paidAt: range } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } }, amountPaise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Shop.aggregate([
        { $match: { createdAt: range } },
        { $group: { _id: "$subscriptionPlan", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
    ]);
    const data = {
        from,
        to,
        registrations,
        businesses,
        successfulPayments: paymentSummary[0]?.count || 0,
        revenuePaise: paymentSummary[0]?.amountPaise || 0,
        userGrowth,
        businessGrowth,
        revenueByMonth,
        subscriptionsByPlan,
        revenueSource: "Manually recorded external payment receipts",
    };
    if (!hasSuperAdminPermission(req.superAdminRole, "finance:read")) {
      delete data.successfulPayments;
      delete data.revenuePaise;
      delete data.revenueByMonth;
      delete data.revenueSource;
    }
    if (!hasSuperAdminPermission(req.superAdminRole, "subscriptions:read")) {
      delete data.subscriptionsByPlan;
    }
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

router.get("/support/tickets", requireSuperAdminPermission("support:read"), async (req, res, next) => {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["Pending", "In Progress", "Resolved"]).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    search: z.string().trim().max(120).optional().default(""),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid support ticket filters." });
  const filter = {};
  if (parsed.data.status) filter.status = parsed.data.status;
  if (parsed.data.priority) filter.priority = parsed.data.priority;
  if (parsed.data.search) {
    const escaped = parsed.data.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    filter.$or = [
      { ticketId: pattern },
      { subject: pattern },
      { description: pattern },
      { contactName: pattern },
      { contactEmail: pattern },
    ];
  }
  try {
    const [tickets, total] = await Promise.all([
      SupportTicket.find(filter)
        .populate("user", "name email phone")
        .populate("shop", "name businessType")
        .sort({ createdAt: -1, _id: -1 })
        .skip((parsed.data.page - 1) * parsed.data.limit)
        .limit(parsed.data.limit)
        .lean(),
      SupportTicket.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: tickets,
      pagination: {
        page: parsed.data.page,
        limit: parsed.data.limit,
        total,
        pages: Math.ceil(total / parsed.data.limit),
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/support/tickets", requireSuperAdminPermission("support:write"), async (req, res, next) => {
  const parsed = z.object({
    subject: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(10000),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).default("Medium"),
    userId: z.string().refine(mongoose.isValidObjectId).optional(),
    shopId: z.string().refine(mongoose.isValidObjectId).optional(),
    contactName: z.string().trim().max(120).optional().default(""),
    contactEmail: z.string().trim().email().max(254).or(z.literal("")).optional().default(""),
    contactPhone: z.string().trim().max(30).optional().default(""),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a ticket subject and description with valid contact details." });
  try {
    let user = null;
    let shop = null;
    if (parsed.data.userId) {
      user = await User.findById(parsed.data.userId).select("name email phone").lean();
      if (!user) return res.status(404).json({ success: false, message: "User account not found." });
    }
    if (parsed.data.shopId) {
      shop = await Shop.findById(parsed.data.shopId).select("name owner").lean();
      if (!shop) return res.status(404).json({ success: false, message: "Business not found." });
      if (user && String(shop.owner) !== String(user._id)) {
        const membership = await Staff.exists({ shop: shop._id, user: user._id, active: true });
        if (!membership) return res.status(400).json({ success: false, message: "The selected user is not associated with this business." });
      }
    }
    const ticket = await SupportTicket.create({
      ...parsed.data,
      user: user?._id || null,
      shop: shop?._id || null,
      contactName: parsed.data.contactName || user?.name || "",
      contactEmail: parsed.data.contactEmail || user?.email || "",
      contactPhone: parsed.data.contactPhone || user?.phone || "",
      ticketId: `UK-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
      createdByEmail: auditActor(req),
    });
    await appendAdminActivity(req, "support-ticket.created", "support-ticket", ticket._id, {
      ticketId: ticket.ticketId,
      subject: ticket.subject,
      priority: ticket.priority,
    });
    return res.status(201).json({ success: true, data: ticket });
  } catch (error) {
    return next(error);
  }
});

router.patch("/support/tickets/:id", requireSuperAdminPermission("support:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid support ticket." });
  const parsed = z.object({
    status: z.enum(["Pending", "In Progress", "Resolved"]).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    reply: z.string().trim().min(1).max(5000).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Submit a valid status, priority, or reply." });
  try {
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found." });
    const before = { status: ticket.status, priority: ticket.priority, replyCount: ticket.replies.length };
    if (parsed.data.status) {
      ticket.status = parsed.data.status;
      ticket.resolvedAt = parsed.data.status === "Resolved" ? new Date() : null;
    }
    if (parsed.data.priority) ticket.priority = parsed.data.priority;
    if (parsed.data.reply) {
      ticket.replies.push({ authorEmail: auditActor(req), message: parsed.data.reply });
    }
    await ticket.save();
    await appendAdminActivity(req, "support-ticket.updated", "support-ticket", ticket._id, {
      before,
      after: { status: ticket.status, priority: ticket.priority, replyCount: ticket.replies.length },
    });
    return res.json({ success: true, data: ticket });
  } catch (error) {
    return next(error);
  }
});

router.get("/announcements", requireSuperAdminPermission("announcements:read"), async (_req, res, next) => {
  try {
    const data = await AdminAnnouncement.find().sort({ createdAt: -1, _id: -1 }).lean();
    return res.json({
      success: true,
      data,
      delivery: "Announcements are recorded in the admin portal. No customer-facing notification channel is configured.",
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/announcements", requireSuperAdminPermission("announcements:write"), async (req, res, next) => {
  const parsed = z.object({
    title: z.string().trim().min(1).max(160),
    message: z.string().trim().min(1).max(10000),
    audience: z.enum(["All users", "Business owners"]).default("All users"),
    status: z.enum(["Draft", "Published"]).default("Draft"),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Enter a valid announcement title, message, and audience." });
  try {
    const announcement = await AdminAnnouncement.create({
      ...parsed.data,
      publishedAt: parsed.data.status === "Published" ? new Date() : null,
      createdByEmail: auditActor(req),
    });
    await appendAdminActivity(req, "announcement.created", "announcement", announcement._id, {
      title: announcement.title,
      status: announcement.status,
      audience: announcement.audience,
    });
    return res.status(201).json({
      success: true,
      data: announcement,
      delivery: "Announcement saved. No customer-facing notification channel is configured.",
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/announcements/:id", requireSuperAdminPermission("announcements:write"), async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid announcement." });
  const parsed = z.object({
    title: z.string().trim().min(1).max(160).optional(),
    message: z.string().trim().min(1).max(10000).optional(),
    audience: z.enum(["All users", "Business owners"]).optional(),
    status: z.enum(["Draft", "Published"]).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: "Submit valid announcement changes." });
  try {
    const announcement = await AdminAnnouncement.findById(req.params.id);
    if (!announcement) return res.status(404).json({ success: false, message: "Announcement not found." });
    if (parsed.data.title !== undefined) announcement.title = parsed.data.title;
    if (parsed.data.message !== undefined) announcement.message = parsed.data.message;
    if (parsed.data.audience !== undefined) announcement.audience = parsed.data.audience;
    if (parsed.data.status !== undefined) {
      announcement.status = parsed.data.status;
      announcement.publishedAt = parsed.data.status === "Published" ? new Date() : null;
    }
    await announcement.save();
    await appendAdminActivity(req, "announcement.updated", "announcement", announcement._id, {
      status: announcement.status,
      audience: announcement.audience,
    });
    return res.json({
      success: true,
      data: announcement,
      delivery: "Announcement saved. No customer-facing notification channel is configured.",
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
