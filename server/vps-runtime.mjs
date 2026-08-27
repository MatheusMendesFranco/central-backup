import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

function resultMeta(startedAt, changes = 0, lastRowId = 0) {
  return {
    changed_db: changes > 0,
    changes,
    duration: Date.now() - startedAt,
    last_row_id: Number(lastRowId || 0),
    rows_read: 0,
    rows_written: changes,
    size_after: 0,
  };
}

class VpsPreparedStatement {
  constructor(database, query, values = []) {
    this.database = database;
    this.query = query;
    this.values = values;
  }

  bind(...values) {
    return new VpsPreparedStatement(this.database, this.query, values);
  }

  execute() {
    const startedAt = Date.now();
    const statement = this.database.prepare(this.query);
    if (statement.reader) {
      const rows = statement.all(...this.values);
      return { success: true, results: rows, meta: resultMeta(startedAt) };
    }
    const result = statement.run(...this.values);
    return { success: true, results: [], meta: resultMeta(startedAt, result.changes, result.lastInsertRowid) };
  }

  async run() {
    return this.execute();
  }

  async all() {
    return this.execute();
  }

  async raw() {
    const statement = this.database.prepare(this.query);
    if (!statement.reader) {
      statement.run(...this.values);
      return [];
    }
    return statement.raw(true).all(...this.values);
  }

  async first(column) {
    const result = this.execute().results[0] || null;
    return column && result ? result[column] ?? null : result;
  }
}

export function createD1Binding(database) {
  return {
    prepare(query) {
      return new VpsPreparedStatement(database, query);
    },
    async batch(statements) {
      return database.transaction((items) => items.map((statement) => statement.execute()))(statements);
    },
    async exec(query) {
      const startedAt = Date.now();
      database.exec(query);
      return { count: 1, duration: Date.now() - startedAt };
    },
    async dump() {
      throw new Error("Use o comando de backup da VPS para exportar o banco.");
    },
  };
}

function safeObjectPath(root, key) {
  const normalizedKey = key.replaceAll("\\", "/").replace(/^\/+/, "");
  const target = path.resolve(root, normalizedKey);
  const normalizedRoot = `${path.resolve(root)}${path.sep}`;
  if (!target.startsWith(normalizedRoot)) throw new Error("invalid_object_key");
  return target;
}

export function createFileBucket(root) {
  return {
    async get(key) {
      const target = safeObjectPath(root, key);
      try {
        const details = await stat(target);
        if (!details.isFile()) return null;
        return { body: Readable.toWeb(createReadStream(target)) };
      } catch (error) {
        if (error && typeof error === "object" && error.code === "ENOENT") return null;
        throw error;
      }
    },
    async put(key, body) {
      const target = safeObjectPath(root, key);
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = `${target}.${crypto.randomUUID()}.tmp`;
      try {
        await pipeline(Readable.fromWeb(body), createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
      return { key };
    },
    async delete(key) {
      await rm(safeObjectPath(root, key), { force: true });
    },
  };
}

function checksum(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function applyMigrations(database, migrationsPath) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS _central_migrations (
      filename TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
  const files = (await readdir(migrationsPath)).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
  const applied = database.prepare("SELECT checksum FROM _central_migrations WHERE filename = ?");
  const record = database.prepare("INSERT INTO _central_migrations (filename, checksum) VALUES (?, ?)");
  for (const filename of files) {
    const sql = await readFile(path.join(migrationsPath, filename), "utf8");
    const digest = checksum(sql);
    const current = applied.get(filename);
    if (current) {
      if (current.checksum !== digest) throw new Error(`A migration aplicada foi alterada: ${filename}`);
      continue;
    }
    database.transaction(() => {
      database.exec(sql);
      record.run(filename, digest);
    })();
  }
}

export async function openVpsRuntime({ databasePath, storagePath, migrationsPath }) {
  await Promise.all([mkdir(path.dirname(databasePath), { recursive: true }), mkdir(storagePath, { recursive: true })]);
  const database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");
  database.pragma("synchronous = NORMAL");
  await applyMigrations(database, migrationsPath);
  return {
    database,
    db: createD1Binding(database),
    bucket: createFileBucket(storagePath),
    close() {
      database.close();
    },
  };
}
