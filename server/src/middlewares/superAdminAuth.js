import jwt from "jsonwebtoken";

const ISSUER = "udhari-khata-super-admin";

export function signSuperAdminToken(email) {
  const secret = process.env.SUPER_ADMIN_JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SUPER_ADMIN_JWT_SECRET must contain at least 32 characters.");
  }
  return jwt.sign(
    { role: "super-admin", email },
    secret,
    { expiresIn: "8h", issuer: ISSUER },
  );
}

export function requireSuperAdmin(req, res, next) {
  const secret = process.env.SUPER_ADMIN_JWT_SECRET;
  if (!secret || secret.length < 32) {
    return res.status(503).json({ success: false, message: "Super Admin authentication is not configured." });
  }
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Super Admin sign-in is required." });
  }
  try {
    const payload = jwt.verify(authorization.slice(7), secret, { issuer: ISSUER });
    if (payload.role !== "super-admin") {
      return res.status(403).json({ success: false, message: "Super Admin access is required." });
    }
    req.superAdminEmail = typeof payload.email === "string"
      ? payload.email
      : process.env.SUPER_ADMIN_EMAIL;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Super Admin session is invalid or expired." });
  }
}
