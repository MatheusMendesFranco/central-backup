import { getRawDb } from "@/db";
import { defaultStages } from "@/db/permissions";
import { getAccessConfig } from "@/db/runtime";
import { hashPassword, passwordPolicyError } from "./password";
import { normalizeEmail, safeSecretEqual } from "./request";
import { PLATFORM_ORGANIZATION_ID, writeSecurityAudit } from "./audit";

export async function platformSetupExists(): Promise<boolean> {
  const setup = await getRawDb().prepare("SELECT id FROM platform_setup WHERE id = 1 LIMIT 1").first();
  return Boolean(setup);
}

export async function createMasterAccount(input: {
  email: string;
  displayName: string;
  password: string;
  request?: Request | null;
}): Promise<boolean> {
  const email = normalizeEmail(input.email);
  const displayName = input.displayName.trim();
  if (!email || !email.includes("@") || displayName.length < 2 || displayName.length > 120) return false;
  if (input.password.length < 24 || passwordPolicyError(input.password)) return false;

  const passwordRecord = await hashPassword(input.password);
  const db = getRawDb();
  const setupGuard = "EXISTS (SELECT 1 FROM platform_setup WHERE id = 1 AND administrator_email = ?)";
  const statements = [
    db.prepare("INSERT INTO platform_setup (id, administrator_email, bootstrap_version) SELECT 1, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM platform_setup WHERE id = 1)").bind(email),
    db.prepare(`INSERT OR IGNORE INTO user_accounts (
      email, display_name, password_hash, password_salt, status, must_change_password, password_version
    ) SELECT ?, ?, ?, ?, 'Ativo', 1, 1 WHERE ${setupGuard}`)
      .bind(email, displayName, passwordRecord.hash, passwordRecord.salt, email),
    db.prepare(`INSERT OR IGNORE INTO organizations (
      id, name, slug, status, plan, owner_email, deployment_stage
    ) SELECT ?, 'Nexus Soluções', 'nexus-plataforma', 'Ativa', 'Plataforma', ?, 'Ativa' WHERE ${setupGuard}`)
      .bind(PLATFORM_ORGANIZATION_ID, email, email),
    db.prepare(`INSERT OR IGNORE INTO organization_members (
      organization_id, user_email, display_name, role, permissions, status, platform_admin
    ) SELECT ?, ?, ?, 'Super administrador', '*', 'Ativo', 1 WHERE ${setupGuard}`)
      .bind(PLATFORM_ORGANIZATION_ID, email, displayName, email),
    db.prepare(`INSERT INTO team_members (
      organization_id, name, email, role, permissions, color, status
    ) SELECT ?, ?, ?, 'Administrador', '*', '#6d5dfc', 'Ativo'
      WHERE ${setupGuard}
      AND NOT EXISTS (SELECT 1 FROM team_members WHERE organization_id = ? AND lower(email) = ?)`)
      .bind(PLATFORM_ORGANIZATION_ID, displayName, email, email, PLATFORM_ORGANIZATION_ID, email),
    ...defaultStages.map(([name, color, probability, outcome], position) => db.prepare(`
      INSERT OR IGNORE INTO pipeline_stages (organization_id, name, position, color, probability, outcome)
      SELECT ?, ?, ?, ?, ?, ? WHERE ${setupGuard}
    `).bind(PLATFORM_ORGANIZATION_ID, name, position, color, probability, outcome, email)),
  ];

  const results = await db.batch(statements);
  if (Number(results[0]?.meta?.changes || 0) !== 1) return false;
  await writeSecurityAudit({
    request: input.request,
    organizationId: PLATFORM_ORGANIZATION_ID,
    actor: displayName,
    actorEmail: email,
    action: "platform.bootstrap.completed",
    entity: "platform_setup",
    detail: "Administrador mestre criado com senha temporária e troca obrigatória.",
  });
  return true;
}

export async function bootstrapMasterFromEnvironment(input: {
  email: string;
  password: string;
  request?: Request | null;
}): Promise<boolean> {
  if (await platformSetupExists()) return false;
  const config = getAccessConfig();
  const configuredEmail = normalizeEmail(config.masterEmail);
  if (!configuredEmail || config.masterInitialPassword.length < 24) return false;
  const emailMatches = await safeSecretEqual(normalizeEmail(input.email), configuredEmail);
  const passwordMatches = await safeSecretEqual(input.password, config.masterInitialPassword);
  if (!emailMatches || !passwordMatches) return false;
  return createMasterAccount({
    email: configuredEmail,
    displayName: config.masterName,
    password: config.masterInitialPassword,
    request: input.request,
  });
}
