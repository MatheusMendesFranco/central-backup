import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { opaqueKey } from "../lib/security/request.ts";

const MASTER_EMAIL = "owner@nexus.example";
const testPassword = () => `Tt9!${randomBytes(24).toString("base64url")}`;
const MASTER_PASSWORD = testPassword();
const MASTER_FINAL_PASSWORD = testPassword();
const WRONG_PASSWORD = testPassword();
const BOOTSTRAP_TOKEN = randomBytes(32).toString("hex");
const SECRETS_MASTER_KEY = randomBytes(32).toString("hex");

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
  const deadline = Date.now() + 15_000;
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

for (const proxyMode of ["caddy", "traefik"]) {
test(`SaaS password flow enforces bootstrap, sessions, RBAC, tenant isolation and audit (${proxyMode})`, { timeout: 90_000 }, async (context) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "central-vps-http-"));
  const databasePath = path.join(temporary, "central.sqlite");
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ["server/vps.mjs"], {
    cwd: path.resolve("."),
    env: {
      ...process.env,
      CENTRAL_SQLITE_PATH: databasePath,
      CENTRAL_STORAGE_PATH: path.join(temporary, "storage"),
      CENTRAL_AUTH_MODE: "password",
      CENTRAL_COOKIE_SECURE: proxyMode === "traefik" ? "true" : "false",
      CENTRAL_PROXY_MODE: proxyMode,
      VINEXT_TRUST_PROXY: "1",
      VINEXT_TRUSTED_HOSTS: "127.0.0.1",
      CENTRAL_SECRETS_MASTER_KEY: SECRETS_MASTER_KEY,
      NEXUS_MASTER_EMAIL: MASTER_EMAIL,
      NEXUS_MASTER_NAME: "Administrador Nexus",
      NEXUS_MASTER_INITIAL_PASSWORD: MASTER_PASSWORD,
      NEXUS_MASTER_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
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

  const request = (method, route, body, cookie = "", headers = {}) => fetch(`${baseUrl}${route}`, {
    method,
    redirect: "manual",
    headers: { ...(proxyMode === "traefik" ? { "x-real-ip": "198.51.100.10" } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...(method === "GET" ? {} : { origin: baseUrl }), ...(cookie ? { cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const get = (route, cookie = "", headers = {}) => request("GET", route, undefined, cookie, headers);
  const post = (route, body, cookie = "", headers = {}) => request("POST", route, body, cookie, headers);
  const patchRequest = (route, body, cookie = "", headers = {}) => request("PATCH", route, body, cookie, headers);
  const deleteRequest = (route, body, cookie = "", headers = {}) => request("DELETE", route, body, cookie, headers);
  const cookieFrom = (response) => (response.headers.get("set-cookie") || "").split(";")[0];

  const root = await get("/");
  assert.equal(root.status, 307);
  assert.match(root.headers.get("location") || "", /^\/login/);
  assert.equal((await get("/admin")).status, 307);
  const loginPage = await get("/login");
  assert.equal(loginPage.status, 200);
  assert.match(await loginPage.text(), /<input\b[^>]*type="password"/);

  assert.equal((await post("/api/setup/bootstrap", { email: MASTER_EMAIL, token: "invalid" })).status, 403);
  assert.equal((await post("/api/setup/bootstrap", { email: MASTER_EMAIL, token: BOOTSTRAP_TOKEN })).status, 201);
  assert.equal((await post("/api/setup/bootstrap", { email: MASTER_EMAIL, token: BOOTSTRAP_TOKEN })).status, 409);
  assert.equal((await post("/api/auth/login", { email: MASTER_EMAIL, password: WRONG_PASSWORD })).status, 401);

  const temporaryLogin = await post("/api/auth/login", { email: MASTER_EMAIL, password: MASTER_PASSWORD, remember: true });
  assert.equal(temporaryLogin.status, 200);
  assert.equal((await temporaryLogin.clone().json()).destination, "/change-password");
  const temporaryCookie = cookieFrom(temporaryLogin);
  assert.match(temporaryCookie, /^central_session=/);
  if (proxyMode === "traefik") assert.match(temporaryLogin.headers.get("set-cookie"), /; Secure/);
  const forcedChange = await get("/", temporaryCookie);
  assert.equal(forcedChange.status, 307);
  assert.equal(forcedChange.headers.get("location"), "/change-password");

  const passwordChange = await post("/api/auth/change-password", { currentPassword: MASTER_PASSWORD, newPassword: MASTER_FINAL_PASSWORD }, temporaryCookie);
  assert.equal(passwordChange.status, 200);
  const changedCookie = cookieFrom(passwordChange);
  assert.match(changedCookie, /^central_session=/);
  assert.equal((await get("/api/admin/platform", temporaryCookie)).status, 403);
  assert.equal((await post("/api/auth/login", { email: MASTER_EMAIL, password: MASTER_PASSWORD })).status, 401);

  const ownerLogin = await post("/api/auth/login", { email: MASTER_EMAIL, password: MASTER_FINAL_PASSWORD });
  assert.equal(ownerLogin.status, 200);
  assert.equal((await ownerLogin.clone().json()).destination, "/admin");
  const ownerCookie = cookieFrom(ownerLogin);
  assert.equal((await get("/api/admin/platform", ownerCookie)).status, 200);

  const companyBResponse = await post("/api/admin/platform", { action: "createOrganization", name: "Tenant B", slug: "tenant-b", plan: "Profissional" }, ownerCookie);
  assert.equal(companyBResponse.status, 201);
  const companyB = (await companyBResponse.json()).organizationId;
  const companyCResponse = await post("/api/admin/platform", { action: "createOrganization", name: "Tenant C", slug: "tenant-c", plan: "Essencial" }, ownerCookie);
  assert.equal(companyCResponse.status, 201);
  const companyC = (await companyCResponse.json()).organizationId;

  const tenantAdminEmail = "admin@tenant.example";
  const tenantAdminPassword = testPassword();
  const inviteB = await post("/api/admin/platform", { action: "inviteOrganizationAdministrator", organizationId: companyB, email: tenantAdminEmail }, ownerCookie);
  assert.equal(inviteB.status, 201);
  const tokenB = new URL((await inviteB.json()).invitationUrl).searchParams.get("token");
  assert.ok(tokenB);
  assert.equal((await post("/api/invitations/accept", { token: tokenB, displayName: "Admin Tenant", password: tenantAdminPassword })).status, 200);
  const tenantLogin = await post("/api/auth/login", { email: tenantAdminEmail, password: tenantAdminPassword });
  assert.equal(tenantLogin.status, 200);
  const tenantCookie = cookieFrom(tenantLogin);
  const tenantWorkspace = await get("/api/workspace", tenantCookie, { "x-central-organization-id": "org-central" });
  assert.equal(tenantWorkspace.status, 200);
  assert.equal((await tenantWorkspace.json()).currentOrganization.id, companyB);
  assert.equal((await get("/api/admin/platform", tenantCookie)).status, 403);

  const inviteC = await post("/api/admin/platform", { action: "inviteOrganizationAdministrator", organizationId: companyC, email: tenantAdminEmail }, ownerCookie);
  const tokenC = new URL((await inviteC.json()).invitationUrl).searchParams.get("token");
  assert.equal((await post("/api/invitations/accept", { token: tokenC }, tenantCookie)).status, 200);
  const multiLogin = await post("/api/auth/login", { email: tenantAdminEmail, password: tenantAdminPassword });
  assert.equal((await multiLogin.clone().json()).destination, "/select-organization");
  const multiCookie = cookieFrom(multiLogin);
  assert.equal((await post("/api/auth/select-organization", { organizationId: "org-central" }, multiCookie)).status, 403);
  assert.equal((await post("/api/auth/select-organization", { organizationId: companyC }, multiCookie)).status, 200);
  const selectedC = await get("/api/workspace", multiCookie, { "x-central-organization-id": companyB });
  assert.equal((await selectedC.json()).currentOrganization.id, companyC);
  assert.equal((await post("/api/auth/select-organization", { organizationId: companyB }, multiCookie)).status, 200);

  const vendorEmail = "vendor@tenant.example";
  const vendorPassword = testPassword();
  const vendorInvite = await post("/api/invitations", { email: vendorEmail, role: "Vendedor" }, multiCookie);
  assert.equal(vendorInvite.status, 201);
  const vendorToken = new URL((await vendorInvite.json()).invitation.invitationUrl).searchParams.get("token");
  assert.equal((await post("/api/invitations/accept", { token: vendorToken, displayName: "Vendor Tenant", password: vendorPassword })).status, 200);
  const vendorLogin = await post("/api/auth/login", { email: vendorEmail, password: vendorPassword });
  const vendorCookie = cookieFrom(vendorLogin);
  assert.equal((await get("/api/invitations", vendorCookie)).status, 403);

  const database = new Database(databasePath);
  const stageB = database.prepare("SELECT id FROM pipeline_stages WHERE organization_id = ? AND outcome = 'open' ORDER BY position LIMIT 1").get(companyB).id;
  const stageC = database.prepare("SELECT id FROM pipeline_stages WHERE organization_id = ? AND outcome = 'open' ORDER BY position LIMIT 1").get(companyC).id;
  const foreignLead = database.prepare("INSERT INTO leads (organization_id, name, pipeline_stage_id, potential_value) VALUES (?, ?, ?, ?)").run(companyC, "Segredo Tenant C", stageC, 99_000);
  const ownLead = database.prepare("INSERT INTO leads (organization_id, name, pipeline_stage_id, potential_value) VALUES (?, ?, ?, ?)").run(companyB, "Lead Tenant B", stageB, 1_250);
  const vendorCrossRead = await get("/api/workspace", vendorCookie, { "x-central-organization-id": companyC });
  const vendorData = await vendorCrossRead.json();
  assert.equal(vendorData.currentOrganization.id, companyB);
  assert.equal(vendorData.leads.some((lead) => lead.name === "Segredo Tenant C"), false);
  assert.equal(vendorData.leads.some((lead) => lead.name === "Lead Tenant B"), true);
  const vendorShell = await get("/api/v1/shell", vendorCookie, { "x-central-organization-id": companyC });
  assert.equal(vendorShell.status, 200);
  assert.equal((await vendorShell.json()).currentOrganization.id, companyB);
  const vendorDashboard = await get("/api/v1/dashboard", vendorCookie, { "x-central-organization-id": companyC });
  assert.equal(vendorDashboard.status, 200);
  const dashboardData = await vendorDashboard.json();
  assert.equal(dashboardData.metrics.openOpportunities, 1);
  assert.equal(dashboardData.metrics.openValue, 1_250);
  assert.equal(dashboardData.pipeline.reduce((total, stage) => total + stage.count, 0), 1);
  const vendorSearch = await get("/api/v1/search?q=Tenant", vendorCookie, { "x-central-organization-id": companyC });
  assert.equal(vendorSearch.status, 200);
  const searchData = await vendorSearch.json();
  assert.equal(searchData.results.some((result) => result.title === "Segredo Tenant C"), false);
  assert.equal(searchData.results.some((result) => result.title === "Lead Tenant B"), true);
  const crossMutation = await patchRequest("/api/workspace", { entity: "lead", id: Number(foreignLead.lastInsertRowid), name: "IDOR" }, vendorCookie, { "x-central-organization-id": companyC });
  assert.equal(crossMutation.status, 404);
  assert.equal(database.prepare("SELECT name FROM leads WHERE id = ?").get(foreignLead.lastInsertRowid).name, "Segredo Tenant C");

  // Additive commercial APIs reuse the real password session, not a body/header tenant.
  assert.equal((await get("/api/v1/pipelines")).status,401);
  assert.equal((await post("/api/v1/pipelines",{name:"Not allowed"},vendorCookie)).status,403);
  const pipelineResponse=await post("/api/v1/pipelines",{name:"Funil Tenant B",template:"consultiva"},multiCookie);
  assert.equal(pipelineResponse.status,201);
  const pipelineB=(await pipelineResponse.json()).data.id;
  const configResponse=await get("/api/v1/pipelines",vendorCookie,{"x-central-organization-id":companyC});
  assert.equal(configResponse.status,200);
  const configB=(await configResponse.json()).data;
  assert.equal(configB.pipelines[0].id,pipelineB);
  const firstStage=configB.pipelines[0].stages.find(stage=>stage.outcome==="open");
  const dealInput={pipelineId:pipelineB,stageId:firstStage.id,title:"Nova negociação B",amount:"350,25"};
  const idempotency={"idempotency-key":"http-commercial-create-01"};
  const createdDeal=await post("/api/v1/opportunities",dealInput,vendorCookie,idempotency);
  assert.equal(createdDeal.status,201);
  const dealB=(await createdDeal.json()).data;
  assert.equal(dealB.amountMinor,35025);
  const retriedDeal=await post("/api/v1/opportunities",dealInput,vendorCookie,idempotency);
  assert.equal(retriedDeal.status,201);
  assert.equal((await retriedDeal.json()).data.id,dealB.id);
  assert.equal((await post("/api/v1/opportunities",{...dealInput,organizationId:companyC},vendorCookie,{"idempotency-key":"tenant-spoof-request"})).status,400);
  assert.equal((await post("/api/v1/pipelines",{name:"CSRF",template:"branco"},multiCookie,{origin:"https://untrusted.invalid"})).status,403);
  assert.equal((await post("/api/v1/pipelines",{name:"X".repeat(33000)},multiCookie)).status,413);
  const summaryResponse=await get(`/api/v1/opportunities?view=summary&pipelineId=${pipelineB}`,vendorCookie);
  assert.equal(summaryResponse.status,200);
  assert.equal((await summaryResponse.json()).data.metrics[0].amountMinor,35025);
  assert.equal((await post("/api/auth/select-organization",{organizationId:companyC},multiCookie)).status,200);
  assert.equal((await get(`/api/v1/opportunities?pipelineId=${pipelineB}`,multiCookie)).status,404);
  assert.equal((await get(`/api/v1/opportunities?view=timeline&id=${dealB.id}`,multiCookie)).status,404);
  assert.equal((await patchRequest("/api/v1/opportunities",{action:"update",id:dealB.id,version:1,title:"IDOR"},multiCookie)).status,404);
  assert.equal((await post("/api/auth/select-organization",{organizationId:companyB},multiCookie)).status,200);
  database.prepare("UPDATE organization_members SET role='Restrito',permissions='workspace:read' WHERE organization_id=? AND user_email=?").run(companyB,vendorEmail);
  assert.equal((await get("/api/v1/pipelines",vendorCookie)).status,403);
  assert.equal((await get(`/api/v1/opportunities?pipelineId=${pipelineB}`,vendorCookie)).status,403);
  database.prepare("UPDATE organization_members SET role='Vendedor' WHERE organization_id=? AND user_email=?").run(companyB,vendorEmail);
  assert.equal(database.prepare("SELECT name FROM leads WHERE id=?").get(ownLead.lastInsertRowid).name,"Lead Tenant B");

  const grantResponse = await post("/api/administrative-access-grants", { administratorEmail: MASTER_EMAIL, reason: "Análise do chamado de integração 123", hours: 1, confirmed: true }, multiCookie);
  assert.equal(grantResponse.status, 201);
  const grantId = (await grantResponse.json()).grant.id;
  assert.equal((await post("/api/admin/platform", { action: "enterOrganization", organizationId: companyB }, ownerCookie)).status, 200);
  const temporaryWorkspace = await get("/api/workspace", ownerCookie);
  const temporaryData = await temporaryWorkspace.json();
  assert.equal(temporaryData.currentOrganization.id, companyB);
  assert.equal(temporaryData.temporaryAdministrativeAccess.id, grantId);
  assert.equal((await deleteRequest("/api/administrative-access-grants", { id: grantId, confirmed: true }, multiCookie)).status, 200);
  assert.equal((await get("/api/workspace", ownerCookie)).status, 403);

  const onlyCEmail = "only-c@tenant.example";
  const onlyCPassword = testPassword();
  assert.equal((await post("/api/auth/select-organization", { organizationId: companyC }, multiCookie)).status, 200);
  const onlyCInvite = await post("/api/invitations", { email: onlyCEmail, role: "Visualizador" }, multiCookie);
  const onlyCToken = new URL((await onlyCInvite.json()).invitation.invitationUrl).searchParams.get("token");
  assert.equal((await post("/api/invitations/accept", { token: onlyCToken, displayName: "Only C", password: onlyCPassword })).status, 200);
  assert.equal((await post("/api/admin/platform", { action: "updateOrganizationStatus", organizationId: companyC, status: "Suspensa", confirmed: true }, ownerCookie)).status, 200);
  const onlyCLogin = await post("/api/auth/login", { email: onlyCEmail, password: onlyCPassword });
  assert.equal((await onlyCLogin.json()).destination, "/access-unavailable");

  const tenantRelogin = await post("/api/auth/login", { email: tenantAdminEmail, password: tenantAdminPassword });
  const tenantBOnlyCookie = cookieFrom(tenantRelogin);
  const memberWorkspace = await get("/api/workspace", tenantBOnlyCookie);
  const vendorMember = (await memberWorkspace.json()).organizationMembers.find((member) => member.userEmail === vendorEmail);
  assert.ok(vendorMember);
  assert.equal((await patchRequest("/api/workspace", { entity: "organizationMember", id: vendorMember.id, status: "Inativo" }, tenantBOnlyCookie)).status, 200);
  assert.equal((await get("/api/v1/dashboard", vendorCookie)).status, 401);
  assert.equal((await get("/api/v1/pipelines", vendorCookie)).status, 401);
  assert.equal((await get(`/api/v1/opportunities?pipelineId=${pipelineB}`, vendorCookie)).status, 401);
  const suspendedVendorLogin = await post("/api/auth/login", { email: vendorEmail, password: vendorPassword });
  assert.equal((await suspendedVendorLogin.json()).destination, "/access-unavailable");

  const forgot = await post("/api/auth/forgot-password", { email: tenantAdminEmail });
  assert.equal(forgot.status, 202);
  assert.match((await forgot.json()).message, /Se os dados estiverem corretos/);
  assert.ok(database.prepare("SELECT id FROM password_reset_tokens WHERE user_email = ?").get(tenantAdminEmail));
  const resetToken = randomBytes(32).toString("hex");
  database.prepare("INSERT INTO password_reset_tokens (id, user_email, token_hash, expires_at) VALUES (?, ?, ?, ?)")
    .run(crypto.randomUUID(), tenantAdminEmail, await opaqueKey("central-password-reset", resetToken), new Date(Date.now() + 60_000).toISOString());
  const resetPassword = testPassword();
  assert.equal((await post("/api/auth/reset-password", { token: resetToken, password: resetPassword })).status, 200);
  assert.equal((await post("/api/auth/login", { email: tenantAdminEmail, password: tenantAdminPassword })).status, 401);
  const resetLogin = await post("/api/auth/login", { email: tenantAdminEmail, password: resetPassword });
  assert.equal(resetLogin.status, 200);
  const resetCookie = cookieFrom(resetLogin);
  assert.equal((await post("/api/auth/logout", {}, resetCookie)).status, 204);
  assert.equal((await get("/api/workspace", resetCookie)).status, 401);

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const untrustedHeaders = proxyMode === "traefik" ? {
      "x-central-client-ip": `203.0.113.${attempt + 1}`,
      "x-forwarded-for": `203.0.113.${attempt + 1}`,
      "cf-connecting-ip": `203.0.113.${attempt + 1}`,
    } : {};
    assert.equal((await post("/api/auth/login", { email: "unknown@example.com", password: WRONG_PASSWORD }, "", untrustedHeaders)).status, 401);
  }
  assert.equal((await post("/api/auth/login", { email: "unknown@example.com", password: WRONG_PASSWORD })).status, 429);
  if (proxyMode === "traefik") {
    assert.equal((await post("/api/auth/login", { email: "unknown@example.com", password: WRONG_PASSWORD }, "", { "x-real-ip": "198.51.100.11" })).status, 401);
    assert.equal((await post("/api/auth/login", { email: "unknown@example.com", password: WRONG_PASSWORD })).status, 429);
  }

  const auditActions = database.prepare("SELECT action FROM audit_logs").all().map((row) => row.action);
  for (const action of ["platform.bootstrap.completed", "auth.login.succeeded", "auth.password.changed", "tenant.admin_access.approved", "tenant.admin_access.revoked", "platform.organization.suspended", "auth.password_reset.completed", "auth.logout"]) {
    assert.ok(auditActions.includes(action), `evento ausente na auditoria: ${action}`);
  }
  assert.equal(database.prepare("SELECT count(*) AS count FROM user_accounts WHERE password_hash LIKE '$2%' AND password_hash NOT LIKE ?").get(`%${MASTER_FINAL_PASSWORD}%`).count >= 4, true);
  assert.equal(database.prepare("SELECT count(*) AS count FROM platform_setup").get().count, 1);
  assert.equal(Number(ownLead.lastInsertRowid) > 0, true);
  database.close();
});
}
