import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const databasePath = path.resolve(process.env.CENTRAL_SQLITE_PATH || "data/central.sqlite");
const storagePath = path.resolve(process.env.CENTRAL_STORAGE_PATH || "data/storage");
const backupRoot = path.resolve(process.env.CENTRAL_BACKUP_PATH || "backups");
const timestamp = new Date().toISOString().replaceAll(":", "-").replace(".", "-");
const destination = path.join(backupRoot, timestamp);

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function filesBelow(root, current = root) {
  const output = [];
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) output.push(...await filesBelow(root, absolute));
    else if (entry.isFile()) output.push(path.relative(root, absolute));
  }
  return output;
}

await mkdir(backupRoot, { recursive: true });
await mkdir(destination, { recursive: false });
const database = new Database(databasePath, { readonly: true, fileMustExist: true });
try {
  const quickCheck = database.pragma("quick_check", { simple: true });
  if (quickCheck !== "ok") throw new Error("O banco não passou no PRAGMA quick_check; backup cancelado.");
  await database.backup(path.join(destination, "central.sqlite"));
} finally {
  database.close();
}
if ((await stat(storagePath).catch(() => null))?.isDirectory()) await cp(storagePath, path.join(destination, "storage"), { recursive: true, force: false });
const files = (await filesBelow(destination)).sort();
const manifest = { version: 1, createdAt: new Date().toISOString(), database: { quickCheck: "ok" }, files: Object.fromEntries(await Promise.all(files.map(async (file) => [file, await digest(path.join(destination, file))]))) };
await writeFile(path.join(destination, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
console.log(JSON.stringify({ level: "info", event: "backup_completed", destination, files: files.length }));
