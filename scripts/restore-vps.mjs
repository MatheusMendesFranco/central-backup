import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, readFile, rename, stat } from "node:fs/promises";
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
for (const [file, expected] of Object.entries(manifest.files || {})) {
  const absolute = path.resolve(source, file);
  if (!absolute.startsWith(`${source}${path.sep}`) || await digest(absolute) !== expected) throw new Error(`Backup inválido: ${file}`);
}
if (!(await stat(path.join(source, "central.sqlite"))).isFile()) throw new Error("O backup não contém central.sqlite.");
if (!confirmed) {
  console.log(JSON.stringify({ level: "info", event: "restore_validated", source, instruction: "Pare o aplicativo e repita com --confirm." }));
  process.exit(0);
}

const suffix = `.pre-restore-${new Date().toISOString().replaceAll(":", "-")}`;
await mkdir(path.dirname(databasePath), { recursive: true });
if (await stat(databasePath).catch(() => null)) await rename(databasePath, `${databasePath}${suffix}`);
await cp(path.join(source, "central.sqlite"), databasePath, { force: false });
if (await stat(path.join(source, "storage")).catch(() => null)) {
  if (await stat(storagePath).catch(() => null)) await rename(storagePath, `${storagePath}${suffix}`);
  await cp(path.join(source, "storage"), storagePath, { recursive: true, force: false });
}
console.log(JSON.stringify({ level: "info", event: "restore_completed", source }));
