export const SUPER_ADMIN_ROLES = [
  "Super Admin",
  "Finance Manager",
  "Marketing Manager",
  "Affiliate Marketer",
  "Sales Executive",
  "Customer Relationship Manager",
  "Support Executive",
];

const ROLE_PERMISSIONS = {
  "Super Admin": ["*"],
  "Finance Manager": [
    "dashboard:read",
    "companies:read",
    "users:read",
    "subscriptions:read",
    "payments:read", "payments:write",
    "reports:read",
    "finance:read", "finance:write",
  ],
  "Marketing Manager": [
    "dashboard:read",
    "companies:read",
    "users:read",
    "campaigns:read", "campaigns:write",
    "followups:read", "followups:write",
    "reports:read",
    "announcements:read", "announcements:write",
  ],
  "Affiliate Marketer": [
    "dashboard:read",
    "affiliate:read",
  ],
  "Sales Executive": [
    "dashboard:read",
    "companies:read",
    "users:read",
    "subscriptions:read",
    "payments:read",
    "followups:read", "followups:write",
  ],
  "Customer Relationship Manager": [
    "dashboard:read",
    "companies:read",
    "users:read",
    "support:read", "support:write",
    "followups:read", "followups:write",
  ],
  "Support Executive": [
    "dashboard:read",
    "users:read",
    "companies:read",
    "support:read", "support:write",
    "announcements:read",
  ],
};

export function permissionsForSuperAdminRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasSuperAdminPermission(role, permission) {
  const permissions = permissionsForSuperAdminRole(role);
  return permissions.includes("*") || permissions.includes(permission);
}
