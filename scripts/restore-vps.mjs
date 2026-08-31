import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, lstat, mkdir, readFile, rename, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const sourceArgument = process.argv.find((value) => value.startsWith("--source="));
if (!sourceArgument) throw new Error("Informe --source=/caminho/do/backup.");
const source = path.resolve(sourceArgument.slice("--source=".length));
const confirmed = process.argv.includes("--confirm");
const databasePath = path.resolve(process.env.CENTRAL_SQLITE_PATH || "data/central.sqlite");
const storagePath = path.resolve(process.env.CENTRAL_STORAGE_PATH || "data/storage");

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

const manifest = JSON.parse(await readFile(path.join(source, "manifest.json"), "utf8"));
if (manifest?.version !== 1 || typeof manifest.createdAt !== "string" || !manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) throw new Error("Manifesto de backup inválido.");
if (!Object.prototype.hasOwnProperty.call(manifest.files, "central.sqlite")) throw new Error("O manifesto não contém central.sqlite.");
const entries = Object.entries(manifest.files);
if (!entries.length || entries.length > 100_000) throw new Error("Quantidade de arquivos do backup inválida.");
for (const [file, expected] of entries) {
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/).includes("..") || typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected)) throw new Error("Manifesto de backup inválido.");
  const absolute = path.resolve(source, file);
  const metadata = await lstat(absolute);
  if (!absolute.startsWith(`${source}${path.sep}`) || !metadata.isFile() || metadata.isSymbolicLink() || await digest(absolute) !== expected) throw new Error(`Backup inválido: ${file}`);
}
if (!(await stat(path.join(source, "central.sqlite"))).isFile()) throw new Error("O backup não contém central.sqlite.");
const backupDatabase = new Database(path.join(source, "central.sqlite"), { readonly: true, fileMustExist: true });
try {
  if (backupDatabase.pragma("quick_check", { simple: true }) !== "ok") throw new Error("O banco do backup está corrompido.");
  const requiredTables = new Set(backupDatabase.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('organizations','organization_members','platform_setup','user_accounts')").all().map((row) => row.name));
  if (requiredTables.size !== 4) throw new Error("O banco do backup não possui o schema obrigatório.");
  if (backupDatabase.pragma("foreign_key_check").length) throw new Error("O banco do backup possui referências inválidas.");
} finally {
  backupDatabase.close();
}
if (!confirmed) {
  console.log(JSON.stringify({ level: "info", event: "restore_validated", source, instruction: "Pare o aplicativo e repita com --confirm." }));
  process.exit(0);
}

const suffix = `.pre-restore-${new Date().toISOString().replaceAll(":", "-")}`;
const candidateDatabasePath = `${databasePath}.restore-candidate${suffix}`;
const candidateStoragePath = `${storagePath}.restore-candidate${suffix}`;
await mkdir(path.dirname(databasePath), { recursive: true });
await cp(path.join(source, "central.sqlite"), candidateDatabasePath, { force: false });
if (await stat(path.join(source, "storage")).catch(() => null)) await cp(path.join(source, "storage"), candidateStoragePath, { recursive: true, force: false });
if (await stat(databasePath).catch(() => null)) await rename(databasePath, `${databasePath}${suffix}`);
await rename(candidateDatabasePath, databasePath);
if (await stat(path.join(source, "storage")).catch(() => null)) {
  if (await stat(storagePath).catch(() => null)) await rename(storagePath, `${storagePath}${suffix}`);
  await rename(candidateStoragePath, storagePath);
}
console.log(JSON.stringify({ level: "info", event: "restore_completed", source }));
