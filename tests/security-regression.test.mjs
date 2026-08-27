import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("anonymous access and implicit administrator bootstrap stay disabled", async () => {
  const [page, workspace, permissions, bootstrap] = await Promise.all([
    read("app/page.tsx"),
    read("app/api/workspace/route.ts"),
    read("db/permissions.ts"),
    read("app/api/setup/bootstrap/route.ts"),
  ]);

  assert.match(page, /requireChatGPTUser\("\/"\)/);
  assert.match(workspace, /authorizeWorkspace\(permission,/);
  assert.doesNotMatch(permissions, /bootstrapFirstAdministrator|temporaryOpenAccess/);
  assert.match(bootstrap, /safeSecretEqual/);
  assert.match(bootstrap, /platform_setup/);
  assert.match(bootstrap, /sameOriginRequest/);
});

test("workspace mutations use a closed entity permission map", async () => {
  const workspace = await read("app/api/workspace/route.ts");
  assert.match(workspace, /entityPermissions/);
  assert.match(workspace, /if \(!permission\) return Response\.json\(\{ error: "Tipo de registro inválido\."/);
  assert.match(workspace, /consumeRateLimit/);
  assert.doesNotMatch(workspace, /permissionFor\([^)]*\) \|\| "workspace:read"/);
});

test("document and provider errors do not expose upstream details", async () => {
  const [documents, whatsapp] = await Promise.all([
    read("app/api/documents/route.ts"),
    read("app/api/whatsapp/route.ts"),
  ]);
  assert.match(documents, /Content-Disposition.*attachment/);
  assert.match(documents, /validateDocumentSignature/);
  assert.match(documents, /sameOriginRequest/);
  assert.match(whatsapp, /validatedProviderBase/);
  assert.match(whatsapp, /providerFetchInit/);
  assert.match(whatsapp, /Não foi possível entregar a mensagem pelo provedor/);
  assert.doesNotMatch(whatsapp, /return Response\.json\(\{ error: detail/);
});

test("OpenAI routes are protected and provider errors stay server-side", async () => {
  const [chat, status] = await Promise.all([
    read("app/api/ai/chat/route.ts"),
    read("app/api/ai/status/route.ts"),
  ]);
  assert.match(status, /authorizeWorkspace\("ai:read"/);
  assert.match(chat, /tool_choice: "auto"/);
  assert.match(chat, /strict: true/g);
  assert.doesNotMatch(chat, /detail:\s*(?:first|final|provider|openai)/i);
  assert.match(chat, /incidentId/);
});
