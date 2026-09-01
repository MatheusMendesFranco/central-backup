// Integration smoke test. Creates/removes only its own ephemeral containers
// and volumes; never use production volumes or credentials here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const image = process.env.CENTRAL_TEST_IMAGE || "central-crm:ci";
const prefix = `central-smoke-${randomBytes(6).toString("hex")}`;
const temporary = await mkdtemp(path.join(tmpdir(), prefix));
const envFile = path.join(temporary, "container.env");
const composeEnvFile = path.join(temporary, "compose.env");
const volumes = [`${prefix}-data`, `${prefix}-backups`, `${prefix}-restored`];
const containers = [];
const password = `Aa9!${randomBytes(24).toString("hex")}`;
const environment = {
  CENTRAL_DOMAIN: "127.0.0.1",
  CENTRAL_PROXY_MODE: "traefik",
  CENTRAL_COOKIE_SECURE: "true",
  CENTRAL_BACKUP_PATH: "/app/backups",
  VINEXT_TRUST_PROXY: "1",
  VINEXT_TRUSTED_HOSTS: "127.0.0.1",
  CENTRAL_SECRETS_MASTER_KEY: randomBytes(32).toString("hex"),
  NEXUS_MASTER_EMAIL: "container-test@example.invalid",
  NEXUS_MASTER_NAME: "Container Test",
  NEXUS_MASTER_INITIAL_PASSWORD: password,
  NEXUS_MASTER_BOOTSTRAP_TOKEN: randomBytes(32).toString("hex"),
};

function docker(args, allowFailure = false) {
  const result = spawnSync("docker", args, { encoding: "utf8", timeout: 120_000 });
  // Never echo stdout: bootstrap returns a temporary credential.
  if (!allowFailure && (result.error || result.status !== 0)) {
    let detail = String(result.error?.message || result.stderr || "");
    for (const secret of [password, environment.CENTRAL_SECRETS_MASTER_KEY, environment.NEXUS_MASTER_BOOTSTRAP_TOKEN]) {
      if (secret) detail = detail.replaceAll(secret, "[redacted]");
    }
    throw new Error(`Docker ${args[0]} failed (exit ${result.status}): ${detail.slice(-2000)}`);
  }
  return result;
}

async function start(dataVolume) {
  const name = `${prefix}-${containers.length}`;
  containers.push(name);
  docker(["run", "-d", "--name", name, "--init", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--tmpfs", "/tmp:size=128m,mode=1777", "--env-file", envFile, "-v", `${dataVolume}:/app/data`, "-v", `${volumes[1]}:/app/backups`, "-p", "127.0.0.1::3000", image]);
  const address = docker(["port", name, "3000/tcp"]).stdout.trim();
  const base = `http://${address}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/readiness`, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return { name, base };
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Container did not become ready.");
}

async function login(base) {
  const page = await fetch(`${base}/login`, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  const html = await page.text();
  assert.match(html, /<input\b[^>]*type="password"/);
  const asset = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
    .map((match) => new URL(match[1], base)).find((url) => url.origin === base);
  assert.ok(asset, "Login must include a local JS/CSS asset");
  assert.equal((await fetch(asset, { signal: AbortSignal.timeout(10_000) })).status, 200);
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, "x-real-ip": "198.51.100.40" },
    body: JSON.stringify({ email: environment.NEXUS_MASTER_EMAIL, password }),
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).destination, "/change-password");
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.match(response.headers.get("set-cookie"), /; Secure/);
}

try {
  await writeFile(envFile, Object.entries(environment).map(([key, value]) => `${key}=${value}`).join("\n"), { mode: 0o600 });
  // Compose dotenv parsing is different from docker --env-file (quotes).
  await writeFile(composeEnvFile, Object.entries(environment).map(([key, value]) => `${key}='${value}'`).join("\n"), { mode: 0o600 });
  const config = JSON.parse(docker(["compose", "--env-file", composeEnvFile, "-f", "docker-compose.easypanel.yml", "config", "--format", "json"]).stdout);
  assert.equal(config.services.app.environment.NEXUS_MASTER_INITIAL_PASSWORD, password);
  assert.equal(config.services.app.environment.CENTRAL_PROXY_MODE, "traefik");
  assert.equal(config.services.app.ports, undefined);
  assert.equal(config.services.app.container_name, undefined);
  for (const volume of volumes) docker(["volume", "create", volume]);

  const first = await start(volumes[0]);
  assert.equal(docker(["exec", first.name, "id", "-u"]).stdout.trim(), "1000");
  docker(["exec", first.name, "node", "scripts/bootstrap-admin.mjs"]);
  assert.notEqual(docker(["exec", first.name, "node", "scripts/bootstrap-admin.mjs"], true).status, 0);
  await login(first.base);
  docker(["exec", first.name, "node", "-e", "require('node:fs').writeFileSync('/app/data/storage/smoke.txt','persistent-fixture')"]);
  const backup = JSON.parse(docker(["exec", first.name, "node", "scripts/backup-vps.mjs"]).stdout.trim());
  assert.equal(backup.event, "backup_completed");
  docker(["exec", first.name, "node", "scripts/restore-vps.mjs", `--source=${backup.destination}`]);
  docker(["stop", first.name]);

  delete environment.NEXUS_MASTER_INITIAL_PASSWORD;
  delete environment.NEXUS_MASTER_BOOTSTRAP_TOKEN;
  await writeFile(envFile, Object.entries(environment).map(([key, value]) => `${key}=${value}`).join("\n"), { mode: 0o600 });
  const second = await start(volumes[0]);
  await login(second.base);
  assert.equal(docker(["exec", second.name, "node", "-e", "process.stdout.write(require('node:fs').readFileSync('/app/data/storage/smoke.txt'))"]).stdout, "persistent-fixture");
  docker(["stop", second.name]);

  docker(["run", "--rm", "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "-v", `${volumes[2]}:/app/data`, "-v", `${volumes[1]}:/app/backups:ro`, image, "node", "scripts/restore-vps.mjs", `--source=${backup.destination}`, "--confirm"]);
  const restored = await start(volumes[2]);
  await login(restored.base);
  assert.equal(docker(["exec", restored.name, "node", "-e", "process.stdout.write(require('node:fs').readFileSync('/app/data/storage/smoke.txt'))"]).stdout, "persistent-fixture");
  console.log("Container smoke passed: non-root, readonly, rendered login/assets, bootstrap, Secure cookies, redeploy persistence, backup and isolated restore.");
} finally {
  for (const name of containers.reverse()) docker(["rm", "-f", name], true);
  for (const volume of volumes) docker(["volume", "rm", volume], true);
  await rm(temporary, { recursive: true, force: true });
}
