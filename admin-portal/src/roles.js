export const ADMIN_ROLE_DETAILS = {
  "Super Admin": {
    description: "Full access to all portal modules, departments, and team controls.",
    permissions: ["All modules", "Manage team and departments", "Manage permissions"],
  },
  "Finance Manager": {
    description: "Manage subscription finances, payment records, and financial reports.",
    permissions: ["Dashboard", "Customers and businesses", "Subscriptions", "Payments", "Financial reports"],
  },
  "Marketing Manager": {
    description: "Manage campaigns, leads, follow-ups, and customer conversions.",
    permissions: ["Dashboard", "Customer records", "Campaigns", "Follow-ups", "Announcements", "Reports"],
  },
  "Affiliate Marketer": {
    description: "Track assigned referrals and view commission performance.",
    permissions: ["Dashboard", "Affiliate referrals and commissions"],
  },
  "Sales Executive": {
    description: "Work with customer accounts, subscriptions, and assigned follow-ups.",
    permissions: ["Dashboard", "Customer records", "Subscriptions", "Payment records", "Follow-ups"],
  },
  "Customer Relationship Manager": {
    description: "Manage customer interactions, follow-ups, and support issues.",
    permissions: ["Dashboard", "Customer records", "Follow-ups", "Support"],
  },
  "Support Executive": {
    description: "Review customer accounts and resolve support tickets.",
    permissions: ["Dashboard", "Customer records", "Support", "Announcements"],
  },
};

export function hasAdminPermission(admin, permission) {
  return Boolean(admin?.permissions?.includes("*") || admin?.permissions?.includes(permission));
}
