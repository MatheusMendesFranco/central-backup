import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { openVpsRuntime } from "../server/vps-runtime.mjs";

test("VPS runtime applies every migration and keeps batches atomic", async (context) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "central-vps-test-"));
  context.after(() => rm(temporary, { recursive: true, force: true }));
  const runtime = await openVpsRuntime({
    databasePath: path.join(temporary, "central.sqlite"),
    storagePath: path.join(temporary, "storage"),
    migrationsPath: path.resolve("drizzle"),
  });
  context.after(() => runtime.close());

  const migrations = await runtime.db.prepare("SELECT filename FROM _central_migrations ORDER BY filename").all();
  assert.ok(migrations.results.some((migration) => migration.filename === "0010_happy_lightspeed.sql"));
  assert.ok(migrations.results.length >= 11);

  const first = runtime.db.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, ?, ?)").bind("org-a", "Empresa A", "empresa-a");
  const invalid = runtime.db.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, ?, ?)").bind("org-b", "Empresa B", "empresa-a");
  await assert.rejects(runtime.db.batch([first, invalid]));
  const organizations = await runtime.db.prepare("SELECT id FROM organizations WHERE id IN ('org-a', 'org-b')").all();
  assert.deepEqual(organizations.results, []);
});

test("VPS file bucket persists bytes and rejects traversal", async (context) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "central-bucket-test-"));
  context.after(() => rm(temporary, { recursive: true, force: true }));
  const runtime = await openVpsRuntime({
    databasePath: path.join(temporary, "central.sqlite"),
    storagePath: path.join(temporary, "storage"),
    migrationsPath: path.resolve("drizzle"),
  });
  context.after(() => runtime.close());

  await runtime.bucket.put("organizations/org-a/documents/file.txt", new Blob(["conteúdo"]).stream());
  const stored = await runtime.bucket.get("organizations/org-a/documents/file.txt");
  assert.ok(stored);
  assert.equal(await new Response(stored.body).text(), "conteúdo");
  assert.equal(await readFile(path.join(temporary, "storage/organizations/org-a/documents/file.txt"), "utf8"), "conteúdo");
  await assert.rejects(runtime.bucket.put("../escape.txt", new Blob(["não"]).stream()));
});
