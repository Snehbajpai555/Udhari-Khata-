export const BUSINESS_TYPES = [
  "wholesaler",
  "retailer",
  "manufacturer",
  "service",
  "affiliate",
  "distributor",
  "freelancer",
  "other",
];

export const BUSINESS_OPERATION_TYPES = {
  wholesaler: "warehouse",
  retailer: null,
  manufacturer: "production",
  service: "service-job",
  affiliate: "affiliate-order",
  distributor: "supply",
  freelancer: "project",
  other: "resource",
};

export const BUSINESS_OPERATION_STATUSES = {
  warehouse: ["Active", "Inactive"],
  production: ["Planned", "In progress", "Completed", "Cancelled"],
  "service-job": ["Open", "In progress", "Completed", "Cancelled"],
  "affiliate-order": ["Pending", "Confirmed", "Commission due", "Commission paid", "Cancelled"],
  supply: ["Ordered", "In transit", "Delivered", "Cancelled"],
  project: ["Planned", "In progress", "Completed", "On hold"],
  resource: ["Available", "In use", "Maintenance", "Retired"],
};

export function getBusinessOperationType(businessType) {
  return BUSINESS_OPERATION_TYPES[businessType] ?? null;
}
