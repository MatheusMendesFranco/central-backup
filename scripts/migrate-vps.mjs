import path from "node:path";
import process from "node:process";
import Database from "better-sqlite3";
import { mkdir } from "node:fs/promises";
import { applyMigrations } from "../server/vps-runtime.mjs";

const databasePath = path.resolve(process.env.CENTRAL_SQLITE_PATH || "data/central.sqlite");
const migrationsPath = path.resolve(process.env.CENTRAL_MIGRATIONS_PATH || "drizzle");
await mkdir(path.dirname(databasePath), { recursive: true });
const database = new Database(databasePath);
try {
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");
  await applyMigrations(database, migrationsPath);
  console.log(JSON.stringify({ level: "info", event: "migrations_applied" }));
} finally {
  database.close();
}
