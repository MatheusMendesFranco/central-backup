import path from "node:path";
import process from "node:process";
import { startProdServer } from "vinext/server/prod-server";
import { openVpsRuntime } from "./vps-runtime.mjs";
import { validateProxyConfig } from "./proxy-config.mjs";

const root = process.cwd();
const databasePath = path.resolve(process.env.CENTRAL_SQLITE_PATH || path.join(root, "data", "central.sqlite"));
const storagePath = path.resolve(process.env.CENTRAL_STORAGE_PATH || path.join(root, "data", "storage"));
const migrationsPath = path.resolve(process.env.CENTRAL_MIGRATIONS_PATH || path.join(root, "drizzle"));

function requireSetting(name, minimumLength = 1) {
  const value = process.env[name]?.trim() || "";
  if (value.length < minimumLength) throw new Error(`${name} não foi configurada corretamente.`);
  return value;
}

if ((process.env.CENTRAL_AUTH_MODE || "password") !== "password") throw new Error("A execução em VPS exige CENTRAL_AUTH_MODE=password.");
requireSetting("CENTRAL_SECRETS_MASTER_KEY", 32);
const proxyMode = validateProxyConfig(process.env);

const runtime = await openVpsRuntime({ databasePath, storagePath, migrationsPath });
const setup = await runtime.db.prepare("SELECT id FROM platform_setup WHERE id = 1 LIMIT 1").first();
if (!setup) {
  requireSetting("NEXUS_MASTER_EMAIL");
  requireSetting("NEXUS_MASTER_NAME", 2);
  requireSetting("NEXUS_MASTER_INITIAL_PASSWORD", 24);
  requireSetting("NEXUS_MASTER_BOOTSTRAP_TOKEN", 32);
}
Object.assign(globalThis, {
  __CENTRAL_PROXY_MODE__: proxyMode,
  __CENTRAL_DB__: runtime.db,
  __CENTRAL_BUCKET__: runtime.bucket,
  __CENTRAL_OPENAI_API_KEY__: process.env.OPENAI_API_KEY || "",
  __CENTRAL_OPENAI_MODEL__: process.env.OPENAI_MODEL || "gpt-5-mini",
  __CENTRAL_BOOTSTRAP_ADMIN_EMAILS__: process.env.CENTRAL_BOOTSTRAP_ADMIN_EMAILS || "",
  __CENTRAL_BOOTSTRAP_TOKEN__: process.env.CENTRAL_BOOTSTRAP_TOKEN || "",
  __NEXUS_MASTER_EMAIL__: process.env.NEXUS_MASTER_EMAIL || "",
  __NEXUS_MASTER_INITIAL_PASSWORD__: process.env.NEXUS_MASTER_INITIAL_PASSWORD || "",
  __NEXUS_MASTER_NAME__: process.env.NEXUS_MASTER_NAME || "Administrador Nexus",
  __NEXUS_MASTER_BOOTSTRAP_TOKEN__: process.env.NEXUS_MASTER_BOOTSTRAP_TOKEN || "",
  __CENTRAL_PASSWORD_RESET_WEBHOOK_URL__: process.env.CENTRAL_PASSWORD_RESET_WEBHOOK_URL || "",
  __CENTRAL_AUTH_MODE__: "password",
  __CENTRAL_COOKIE_SECURE__: process.env.CENTRAL_COOKIE_SECURE || "true",
  __CENTRAL_EVOLUTION_ALLOWED_HOSTS__: process.env.CENTRAL_EVOLUTION_ALLOWED_HOSTS || "",
  __CENTRAL_MEMBER_EMAILS__: "",
  __CENTRAL_TEMPORARY_OPEN_ACCESS__: "false",
  __CENTRAL_SECRETS_MASTER_KEY__: process.env.CENTRAL_SECRETS_MASTER_KEY || "",
});

const { server } = await startProdServer({
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "0.0.0.0",
  outDir: path.join(root, "dist"),
});

let stopping = false;
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(JSON.stringify({ level: "info", event: "shutdown_started", signal }));
  const timeout = setTimeout(() => process.exit(1), 10_000);
  timeout.unref();
  server.close(() => {
    runtime.close();
    clearTimeout(timeout);
    process.exit(0);
  });
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
