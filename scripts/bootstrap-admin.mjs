import { randomBytes } from "node:crypto";
import path from "node:path";
import process from "node:process";
import { hash } from "bcryptjs";
import { openVpsRuntime } from "../server/vps-runtime.mjs";

const email = (process.env.NEXUS_MASTER_EMAIL || "").trim().toLowerCase();
const displayName = (process.env.NEXUS_MASTER_NAME || "Administrador Nexus").trim();
const bootstrapToken = process.env.NEXUS_MASTER_BOOTSTRAP_TOKEN || "";
const databasePath = path.resolve(process.env.CENTRAL_SQLITE_PATH || "data/central.sqlite");
const storagePath = path.resolve(process.env.CENTRAL_STORAGE_PATH || "data/storage");
const migrationsPath = path.resolve(process.env.CENTRAL_MIGRATIONS_PATH || "drizzle");

if (!email.includes("@") || displayName.length < 2 || bootstrapToken.length < 32) {
  throw new Error("Configure NEXUS_MASTER_EMAIL, NEXUS_MASTER_NAME e NEXUS_MASTER_BOOTSTRAP_TOKEN antes do bootstrap.");
}

function temporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_";
  const bytes = randomBytes(28);
  const characters = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]);
  characters.splice(0, 4, "N", "x", "7", "!");
  return characters.join("");
}

const password = process.env.NEXUS_MASTER_INITIAL_PASSWORD || temporaryPassword();
if (password.length < 24 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
  throw new Error("NEXUS_MASTER_INITIAL_PASSWORD deve ter ao menos 24 caracteres e combinar maiúscula, minúscula, número e símbolo.");
}

const runtime = await openVpsRuntime({ databasePath, storagePath, migrationsPath });
try {
  if (runtime.database.prepare("SELECT id FROM platform_setup WHERE id = 1").get()) throw new Error("O bootstrap já foi concluído e não pode ser repetido.");
  const passwordHash = await hash(password, 12);
  runtime.database.transaction(() => {
    runtime.database.prepare("INSERT INTO platform_setup (id, administrator_email, bootstrap_version) VALUES (1, ?, 1)").run(email);
    runtime.database.prepare(`INSERT INTO user_accounts (
      email, display_name, password_hash, password_salt, status, must_change_password, password_version
    ) VALUES (?, ?, ?, '', 'Ativo', 1, 1)`).run(email, displayName, passwordHash);
    runtime.database.prepare(`INSERT INTO organizations (
      id, name, slug, status, plan, owner_email, deployment_stage
    ) VALUES ('org-central', 'Nexus Soluções', 'nexus-plataforma', 'Ativa', 'Plataforma', ?, 'Ativa')`).run(email);
    runtime.database.prepare(`INSERT INTO organization_members (
      organization_id, user_email, display_name, role, permissions, status, platform_admin
    ) VALUES ('org-central', ?, ?, 'Super administrador', '*', 'Ativo', 1)`).run(email, displayName);
    runtime.database.prepare(`INSERT INTO team_members (
      organization_id, name, email, role, permissions, color, status
    ) VALUES ('org-central', ?, ?, 'Administrador', '*', '#6d5dfc', 'Ativo')`).run(displayName, email);
    runtime.database.prepare(`INSERT INTO audit_logs (
      organization_id, actor, actor_email, action, entity, detail
    ) VALUES ('org-central', ?, ?, 'platform.bootstrap.completed', 'platform_setup', 'Administrador mestre criado com troca obrigatória de senha.')`).run(displayName, email);
  })();
  process.stdout.write(`${JSON.stringify({
    email,
    temporaryPassword: password,
    mustChangePassword: true,
    message: "Exiba esta credencial uma única vez e remova NEXUS_MASTER_INITIAL_PASSWORD do ambiente após o primeiro acesso.",
  })}\n`);
} finally {
  runtime.close();
}
