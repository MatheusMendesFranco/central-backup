import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitUntilReady(process, baseUrl) {
  let output = "";
  process.stdout.on("data", (chunk) => { output += String(chunk); });
  process.stderr.on("data", (chunk) => { output += String(chunk); });
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) throw new Error(`Servidor VPS encerrou antes do teste: ${output}`);
    try {
      const response = await fetch(`${baseUrl}/api/readiness`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Servidor VPS não ficou pronto: ${output}`);
}

test("VPS password flow bootstraps once and blocks cross-tenant reads", { timeout: 30_000 }, async (context) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "central-vps-http-"));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server/vps.mjs"], {
    cwd: path.resolve("."),
    env: {
      ...process.env,
      CENTRAL_SQLITE_PATH: path.join(temporary, "central.sqlite"),
      CENTRAL_STORAGE_PATH: path.join(temporary, "storage"),
      CENTRAL_AUTH_MODE: "password",
      CENTRAL_COOKIE_SECURE: "false",
      CENTRAL_SECRETS_MASTER_KEY: "0123456789abcdef0123456789abcdef",
      CENTRAL_BOOTSTRAP_ADMIN_EMAILS: "owner@example.com",
      CENTRAL_BOOTSTRAP_TOKEN: "abcdef0123456789abcdef0123456789",
      PORT: String(port),
      HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  context.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    await rm(temporary, { recursive: true, force: true });
  });
  await waitUntilReady(child, baseUrl);

  const post = (route, body, cookie = "", headers = {}) => fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl, ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify(body),
  });

  const root = await fetch(`${baseUrl}/`, { redirect: "manual" });
  assert.equal(root.status, 307);
  assert.match(root.headers.get("location") || "", /^\/login/);

  const setupPayload = { email: "owner@example.com", displayName: "Owner Test", password: "Senha-Owner-2026!", token: "abcdef0123456789abcdef0123456789" };
  assert.equal((await post("/api/setup/bootstrap", setupPayload)).status, 201);
  assert.equal((await post("/api/setup/bootstrap", setupPayload)).status, 409);

  const ownerLogin = await post("/api/auth/login", { email: "owner@example.com", password: "Senha-Owner-2026!" });
  assert.equal(ownerLogin.status, 200);
  const ownerCookie = (ownerLogin.headers.get("set-cookie") || "").split(";")[0];
  assert.match(ownerCookie, /^central_session=/);

  const company = await post("/api/workspace", { entity: "organization", name: "Tenant B", slug: "tenant-b", plan: "Essencial" }, ownerCookie);
  assert.equal(company.status, 201);
  const companyId = (await company.json()).record.id;

  const invitation = await post("/api/invitations", { email: "member@example.com", role: "Vendedor" }, ownerCookie, { "x-central-organization-id": "org-central" });
  assert.equal(invitation.status, 201);
  const invitationUrl = (await invitation.json()).invitation.invitationUrl;
  const token = new URL(invitationUrl).searchParams.get("token");
  assert.ok(token);
  assert.equal((await post("/api/invitations/accept", { token, displayName: "Member Test", password: "Senha-Member-2026!" })).status, 200);

  const memberLogin = await post("/api/auth/login", { email: "member@example.com", password: "Senha-Member-2026!" });
  assert.equal(memberLogin.status, 200);
  const memberCookie = (memberLogin.headers.get("set-cookie") || "").split(";")[0];
  const ownTenant = await fetch(`${baseUrl}/api/workspace`, { headers: { cookie: memberCookie, "x-central-organization-id": "org-central" } });
  const crossTenant = await fetch(`${baseUrl}/api/workspace`, { headers: { cookie: memberCookie, "x-central-organization-id": companyId } });
  assert.equal(ownTenant.status, 200);
  assert.equal(crossTenant.status, 403);
  assert.equal((await post("/api/auth/logout", {}, memberCookie)).status, 204);
});
