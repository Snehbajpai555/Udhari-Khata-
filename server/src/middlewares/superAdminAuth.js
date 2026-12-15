import jwt from "jsonwebtoken";
import SuperAdminTeamMember from "../models/SuperAdminTeamMember.js";
import { hasSuperAdminPermission, permissionsForSuperAdminRole, SUPER_ADMIN_ROLES } from "../utils/superAdminRoles.js";

const ISSUER = "udhari-khata-super-admin";

export function signSuperAdminToken({ email, role = "Super Admin", memberId = null }) {
  const secret = process.env.SUPER_ADMIN_JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SUPER_ADMIN_JWT_SECRET must contain at least 32 characters.");
  }
  return jwt.sign(
    { role, email, ...(memberId ? { sub: memberId } : {}) },
    secret,
    { expiresIn: "8h", issuer: ISSUER },
  );
}

export async function requireSuperAdmin(req, res, next) {
  const secret = process.env.SUPER_ADMIN_JWT_SECRET;
  if (!secret || secret.length < 32) {
    return res.status(503).json({ success: false, message: "Super Admin authentication is not configured." });
  }
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Super Admin sign-in is required." });
  }
  let payload;
  try {
    payload = jwt.verify(authorization.slice(7), secret, { issuer: ISSUER });
  } catch {
    return res.status(401).json({ success: false, message: "Super Admin session is invalid or expired." });
  }

  const role = payload.role === "super-admin" ? "Super Admin" : payload.role;
  if (!SUPER_ADMIN_ROLES.includes(role)) {
    return res.status(403).json({ success: false, message: "Super Admin access is required." });
  }

  if (payload.sub) {
    const member = await SuperAdminTeamMember.findById(payload.sub).lean();
    if (!member || !member.active || member.role !== role) {
      return res.status(401).json({ success: false, message: "This admin account is inactive or no longer valid." });
    }
    req.superAdminId = String(member._id);
    req.superAdminEmail = member.email;
    req.superAdminName = member.name;
  } else {
    const configuredEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    if (role !== "Super Admin" || payload.email?.toLowerCase() !== configuredEmail) {
      return res.status(401).json({ success: false, message: "Super Admin session is invalid or expired." });
    }
    req.superAdminEmail = configuredEmail;
    req.superAdminName = "Super Admin";
  }

  req.superAdminRole = role;
  req.superAdminPermissions = permissionsForSuperAdminRole(role);
  return next();
}

export function requireSuperAdminPermission(permission) {
  return (req, res, next) => {
    if (!hasSuperAdminPermission(req.superAdminRole, permission)) {
      return res.status(403).json({ success: false, message: "You do not have permission to perform this action." });
    }
    return next();
  };
}
