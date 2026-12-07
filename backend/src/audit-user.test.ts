import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAuditUser, UNKNOWN_AUDIT_USER } from "./audit-user.js";

test("normalizes the audit user and uses a safe fallback", () => {
  assert.equal(normalizeAuditUser("  João\nVictor  "), "João Victor");
  assert.equal(normalizeAuditUser(" \t "), UNKNOWN_AUDIT_USER);
  assert.equal(normalizeAuditUser(undefined), UNKNOWN_AUDIT_USER);
  assert.equal(normalizeAuditUser("a".repeat(120)).length, 100);
});
