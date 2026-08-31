import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const projectRoot = path.resolve(import.meta.dirname, "..");

test("VPS backup validates SQLite and restore rejects an empty manifest", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "central-backup-test-"));
  const databasePath = path.join(temporary, "data", "central.sqlite");
  const storagePath = path.join(temporary, "data", "storage");
  const backupPath = path.join(temporary, "backups");
  await mkdir(storagePath, { recursive: true });
  await writeFile(path.join(storagePath, "document.txt"), "conteúdo");
  const database = new Database(databasePath);
  try {
    database.exec("CREATE TABLE organizations (id TEXT PRIMARY KEY); CREATE TABLE organization_members (id INTEGER PRIMARY KEY); CREATE TABLE platform_setup (id INTEGER PRIMARY KEY); CREATE TABLE user_accounts (email TEXT PRIMARY KEY);");
  } finally {
    database.close();
  }
  const environment = { ...process.env, CENTRAL_SQLITE_PATH: databasePath, CENTRAL_STORAGE_PATH: storagePath, CENTRAL_BACKUP_PATH: backupPath };
  await execute(process.execPath, ["scripts/backup-vps.mjs"], { cwd: projectRoot, env: environment });
  const [backupDirectory] = await readdir(backupPath);
  const source = path.join(backupPath, backupDirectory);
  const manifest = JSON.parse(await readFile(path.join(source, "manifest.json"), "utf8"));
  assert.equal(manifest.version, 1);
  assert.match(manifest.files["central.sqlite"], /^[a-f0-9]{64}$/);
  const validation = await execute(process.execPath, ["scripts/restore-vps.mjs", `--source=${source}`], { cwd: projectRoot, env: environment });
  assert.match(validation.stdout, /restore_validated/);
  await writeFile(path.join(source, "manifest.json"), JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files: {} }));
  await assert.rejects(execute(process.execPath, ["scripts/restore-vps.mjs", `--source=${source}`], { cwd: projectRoot, env: environment }), /manifesto não contém central\.sqlite/i);
});
