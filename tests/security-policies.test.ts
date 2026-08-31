import assert from "node:assert/strict";
import test from "node:test";
import { csvCell } from "../lib/security/csv.ts";

test("CSV exports neutralize formula injection and preserve cell quoting", () => {
  for (const input of ["=1+1", "+SUM(A1:A2)", "-2+3", "@SUM(A1)", "  =cmd", "\t+1", "\r=1", "\n-1"]) assert.ok(csvCell(input).startsWith('"\''));
  assert.equal(csvCell('Nome; com "aspas"'), '"Nome; com ""aspas"""');
  assert.equal(csvCell("Contato"), '"Contato"');
  assert.equal(csvCell(null), '""');
});
import { canWorkspacePermission, capabilitiesFor } from "../lib/security/authorization.ts";
import { validateDocumentSignature } from "../lib/security/file-upload.ts";
import { validatedHttpsEndpoint, validatedProviderBase } from "../lib/security/outbound-url.ts";
import { selectTenant } from "../lib/security/tenant.ts";
import { generateTemporaryPassword, hashPassword, isModernPasswordHash, passwordPolicyError, verifyPassword } from "../lib/security/password.ts";

test("RBAC denies capabilities outside the role profile", () => {
  assert.equal(canWorkspacePermission({ role: "Visualizador", declared: "*", platformAdmin: false, permission: "commercial:write" }), false);
  assert.equal(canWorkspacePermission({ role: "Vendedor", declared: "commercial:write", platformAdmin: false, permission: "commercial:read" }), true);
  assert.equal(canWorkspacePermission({ role: "Vendedor", declared: "commercial:write", platformAdmin: false, permission: "commercial:read_cost" }), false);
  assert.equal(canWorkspacePermission({ role: "Administrador", declared: "*", platformAdmin: false, permission: "organizations:write" }), false);
  assert.ok(capabilitiesFor({ role: "Gestor", declared: "*", platformAdmin: false }).includes("audit:read"));
});

test("tenant selection rejects an explicit cross-tenant identifier", () => {
  assert.deepEqual(selectTenant("org-b", ["org-a"], ["org-a"]), {
    allowed: false,
    organizationId: "",
    reason: "organization_not_allowed",
  });
  assert.deepEqual(selectTenant("org-a", ["org-a"], ["org-a"]), { allowed: true, organizationId: "org-a" });
});

test("provider URLs require exact allowlisted HTTPS hosts", () => {
  assert.equal(validatedProviderBase("https://graph.facebook.com/v23.0", "meta", new Set()), "https://graph.facebook.com/v23.0");
  assert.equal(validatedProviderBase("https://wa.example.com", "evolution", new Set(["wa.example.com"])), "https://wa.example.com");
  for (const value of [
    "http://graph.facebook.com",
    "https://graph.facebook.com.evil.example",
    "https://127.0.0.1",
    "https://[::1]",
    "https://user:secret@graph.facebook.com",
  ]) {
    assert.throws(() => validatedProviderBase(value, "meta", new Set()));
  }
  assert.throws(() => validatedProviderBase("https://wa.example.com", "evolution", new Set()));
});

test("password reset webhooks reject local and credentialed destinations", () => {
  assert.equal(validatedHttpsEndpoint("https://automation.example.com/password-reset"), "https://automation.example.com/password-reset");
  for (const value of ["http://automation.example.com", "https://127.0.0.1/reset", "https://localhost/reset", "https://user:secret@automation.example.com/reset"]) {
    assert.throws(() => validatedHttpsEndpoint(value));
  }
});

test("document signatures are checked independently of browser MIME", () => {
  assert.equal(validateDocumentSignature("pdf", new TextEncoder().encode("%PDF-1.7")), true);
  assert.equal(validateDocumentSignature("pdf", new TextEncoder().encode("<script>")), false);
  assert.equal(validateDocumentSignature("png", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  assert.equal(validateDocumentSignature("xlsx", Uint8Array.from([0x50, 0x4b, 0x03, 0x04])), true);
});

test("password authentication enforces policy and stores only a derived hash", async () => {
  assert.match(passwordPolicyError("curta") || "", /12 caracteres/);
  const password = generateTemporaryPassword();
  const incorrectPassword = generateTemporaryPassword();
  assert.equal(passwordPolicyError(password), null);
  const record = await hashPassword(password);
  assert.notEqual(record.hash, password);
  assert.equal(isModernPasswordHash(record.hash), true);
  assert.equal(await verifyPassword(password, record.hash, record.salt), true);
  assert.equal(await verifyPassword(incorrectPassword, record.hash, record.salt), false);
  const temporary = generateTemporaryPassword();
  assert.ok(temporary.length >= 24);
  assert.equal(passwordPolicyError(temporary), null);
});
