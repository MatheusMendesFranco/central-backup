export type CentralR2Bucket = {
  get(key: string): Promise<{ body: ReadableStream<Uint8Array> } | null>;
  put(key: string, body: ReadableStream<Uint8Array>, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<unknown>;
};

type CentralRuntime = typeof globalThis & {
  __CENTRAL_BUCKET__?: CentralR2Bucket;
  __CENTRAL_OPENAI_API_KEY__?: string;
  __CENTRAL_OPENAI_MODEL__?: string;
  __CENTRAL_BOOTSTRAP_ADMIN_EMAILS__?: string;
  __CENTRAL_BOOTSTRAP_TOKEN__?: string;
  __NEXUS_MASTER_EMAIL__?: string;
  __NEXUS_MASTER_INITIAL_PASSWORD__?: string;
  __NEXUS_MASTER_NAME__?: string;
  __NEXUS_MASTER_BOOTSTRAP_TOKEN__?: string;
  __CENTRAL_PASSWORD_RESET_WEBHOOK_URL__?: string;
  __CENTRAL_AUTH_MODE__?: string;
  __CENTRAL_COOKIE_SECURE__?: string;
  __CENTRAL_EVOLUTION_ALLOWED_HOSTS__?: string;
  __CENTRAL_MEMBER_EMAILS__?: string;
  __CENTRAL_TEMPORARY_OPEN_ACCESS__?: string;
  __CENTRAL_SECRETS_MASTER_KEY__?: string;
};

export function getBucket(): CentralR2Bucket {
  const bucket = (globalThis as CentralRuntime).__CENTRAL_BUCKET__;
  if (!bucket) throw new Error("Armazenamento de documentos indisponível para esta solicitação.");
  return bucket;
}

export function getOpenAIConfig() {
  const runtime = globalThis as CentralRuntime;
  return {
    apiKey: runtime.__CENTRAL_OPENAI_API_KEY__ || "",
    model: runtime.__CENTRAL_OPENAI_MODEL__ || "gpt-5-mini",
  };
}

export function getAccessConfig() {
  const runtime = globalThis as CentralRuntime;
  return {
    bootstrapAdminEmails: runtime.__NEXUS_MASTER_EMAIL__ || runtime.__CENTRAL_BOOTSTRAP_ADMIN_EMAILS__ || "",
    bootstrapToken: runtime.__NEXUS_MASTER_BOOTSTRAP_TOKEN__ || runtime.__CENTRAL_BOOTSTRAP_TOKEN__ || "",
    masterEmail: runtime.__NEXUS_MASTER_EMAIL__ || "",
    masterInitialPassword: runtime.__NEXUS_MASTER_INITIAL_PASSWORD__ || "",
    masterName: runtime.__NEXUS_MASTER_NAME__ || "Administrador Nexus",
    passwordResetWebhookUrl: runtime.__CENTRAL_PASSWORD_RESET_WEBHOOK_URL__ || "",
    authMode: runtime.__CENTRAL_AUTH_MODE__ === "password" ? "password" as const : "chatgpt" as const,
    cookieSecure: runtime.__CENTRAL_COOKIE_SECURE__ !== "false",
    evolutionAllowedHosts: runtime.__CENTRAL_EVOLUTION_ALLOWED_HOSTS__ || "",
    memberEmails: runtime.__CENTRAL_MEMBER_EMAILS__ || "",
    temporaryOpenAccess: runtime.__CENTRAL_TEMPORARY_OPEN_ACCESS__ === "true",
  };
}

export function getSecretsMasterKey() {
  return (globalThis as CentralRuntime).__CENTRAL_SECRETS_MASTER_KEY__ || "";
}
