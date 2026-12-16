import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSuperAdminPermission, permissionsForSuperAdminRole } from "../src/utils/superAdminRoles.js";

test("Super Admin permissions cover all protected modules", () => {
  assert.equal(hasSuperAdminPermission("Super Admin", "team:write"), true);
  assert.equal(hasSuperAdminPermission("Super Admin", "payments:write"), true);
  assert.equal(hasSuperAdminPermission("Super Admin", "followups:write"), true);
});

test("department roles receive appropriate restricted permissions", () => {
  assert.equal(hasSuperAdminPermission("Finance Manager", "payments:write"), true);
  assert.equal(hasSuperAdminPermission("Finance Manager", "team:write"), false);
  assert.equal(hasSuperAdminPermission("Marketing Manager", "campaigns:write"), true);
  assert.equal(hasSuperAdminPermission("Marketing Manager", "payments:write"), false);
  assert.equal(hasSuperAdminPermission("Marketing Manager", "finance:read"), false);
  assert.equal(hasSuperAdminPermission("Sales Executive", "followups:write"), true);
  assert.equal(hasSuperAdminPermission("Sales Executive", "payments:write"), false);
  assert.equal(hasSuperAdminPermission("Customer Relationship Manager", "support:write"), true);
  assert.equal(hasSuperAdminPermission("Support Executive", "support:write"), true);
  assert.equal(hasSuperAdminPermission("Support Executive", "team:read"), false);
  assert.equal(hasSuperAdminPermission("Affiliate Marketer", "affiliate:read"), true);
  assert.equal(hasSuperAdminPermission("Affiliate Marketer", "affiliate:write"), false);
  assert.equal(hasSuperAdminPermission("Affiliate Marketer", "team:read"), false);
  assert.deepEqual(permissionsForSuperAdminRole("Unknown"), []);
});
