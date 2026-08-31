/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import type { CentralR2Bucket } from "../db/runtime";

type AssetFetcher = { fetch(request: Request): Promise<Response> };

interface Env {
  ASSETS: AssetFetcher;
  DB: unknown;
  BUCKET: CentralR2Bucket;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  CENTRAL_BOOTSTRAP_ADMIN_EMAILS?: string;
  CENTRAL_BOOTSTRAP_TOKEN?: string;
  NEXUS_MASTER_EMAIL?: string;
  NEXUS_MASTER_INITIAL_PASSWORD?: string;
  NEXUS_MASTER_NAME?: string;
  NEXUS_MASTER_BOOTSTRAP_TOKEN?: string;
  CENTRAL_PASSWORD_RESET_WEBHOOK_URL?: string;
  CENTRAL_AUTH_MODE?: string;
  CENTRAL_COOKIE_SECURE?: string;
  CENTRAL_EVOLUTION_ALLOWED_HOSTS?: string;
  CENTRAL_MEMBER_EMAILS?: string;
  CENTRAL_TEMPORARY_OPEN_ACCESS?: string;
  CENTRAL_SECRETS_MASTER_KEY?: string;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Content-Security-Policy", "default-src 'self'; base-uri 'self'; connect-src 'self'; font-src 'self' data:; form-action 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; object-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; upgrade-insecure-requests"],
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
  ["Permissions-Policy", "camera=(), geolocation=(), microphone=(), payment=(), usb=()"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["X-Content-Type-Options", "nosniff"],
  ["X-Frame-Options", "DENY"],
];

function secureResponse(response: Response, requestId: string, secureTransport: boolean): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (secureTransport) headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  headers.set("X-Request-Id", requestId);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const startedAt = Date.now();
    const requestId = crypto.randomUUID();
    const runtime = globalThis as typeof globalThis & {
      __CENTRAL_DB__?: unknown;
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
    if (env?.DB) runtime.__CENTRAL_DB__ = env.DB;
    if (env?.BUCKET) runtime.__CENTRAL_BUCKET__ = env.BUCKET;
    runtime.__CENTRAL_OPENAI_API_KEY__ = env?.OPENAI_API_KEY ?? runtime.__CENTRAL_OPENAI_API_KEY__;
    runtime.__CENTRAL_OPENAI_MODEL__ = env?.OPENAI_MODEL ?? runtime.__CENTRAL_OPENAI_MODEL__;
    runtime.__CENTRAL_BOOTSTRAP_ADMIN_EMAILS__ = env?.CENTRAL_BOOTSTRAP_ADMIN_EMAILS ?? runtime.__CENTRAL_BOOTSTRAP_ADMIN_EMAILS__;
    runtime.__CENTRAL_BOOTSTRAP_TOKEN__ = env?.CENTRAL_BOOTSTRAP_TOKEN ?? runtime.__CENTRAL_BOOTSTRAP_TOKEN__;
    runtime.__NEXUS_MASTER_EMAIL__ = env?.NEXUS_MASTER_EMAIL ?? runtime.__NEXUS_MASTER_EMAIL__;
    runtime.__NEXUS_MASTER_INITIAL_PASSWORD__ = env?.NEXUS_MASTER_INITIAL_PASSWORD ?? runtime.__NEXUS_MASTER_INITIAL_PASSWORD__;
    runtime.__NEXUS_MASTER_NAME__ = env?.NEXUS_MASTER_NAME ?? runtime.__NEXUS_MASTER_NAME__;
    runtime.__NEXUS_MASTER_BOOTSTRAP_TOKEN__ = env?.NEXUS_MASTER_BOOTSTRAP_TOKEN ?? runtime.__NEXUS_MASTER_BOOTSTRAP_TOKEN__;
    runtime.__CENTRAL_PASSWORD_RESET_WEBHOOK_URL__ = env?.CENTRAL_PASSWORD_RESET_WEBHOOK_URL ?? runtime.__CENTRAL_PASSWORD_RESET_WEBHOOK_URL__;
    runtime.__CENTRAL_AUTH_MODE__ = env?.CENTRAL_AUTH_MODE ?? runtime.__CENTRAL_AUTH_MODE__;
    runtime.__CENTRAL_COOKIE_SECURE__ = env?.CENTRAL_COOKIE_SECURE ?? runtime.__CENTRAL_COOKIE_SECURE__;
    runtime.__CENTRAL_EVOLUTION_ALLOWED_HOSTS__ = env?.CENTRAL_EVOLUTION_ALLOWED_HOSTS ?? runtime.__CENTRAL_EVOLUTION_ALLOWED_HOSTS__;
    runtime.__CENTRAL_MEMBER_EMAILS__ = env?.CENTRAL_MEMBER_EMAILS ?? runtime.__CENTRAL_MEMBER_EMAILS__;
    runtime.__CENTRAL_TEMPORARY_OPEN_ACCESS__ = env?.CENTRAL_TEMPORARY_OPEN_ACCESS ?? runtime.__CENTRAL_TEMPORARY_OPEN_ACCESS__;
    runtime.__CENTRAL_SECRETS_MASTER_KEY__ = env?.CENTRAL_SECRETS_MASTER_KEY ?? runtime.__CENTRAL_SECRETS_MASTER_KEY__;
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete("x-central-client-ip");
    const edgeAddress = request.headers.get("cf-connecting-ip")?.trim();
    if (edgeAddress) headers.set("x-central-client-ip", edgeAddress);
    headers.set("x-request-id", requestId);
    const identifiedRequest = new Request(request, { headers });
    let response: Response;
    try {
      if (url.pathname === "/_vinext/image") {
        const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
        response = await handleImageOptimization(identifiedRequest, {
          fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
          transformImage: async (body, { width, format, quality }) => {
            const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
            return result.response();
          },
        }, allowedWidths);
      } else {
        response = await handler.fetch(identifiedRequest, env, ctx);
      }
    } catch {
      console.error(JSON.stringify({ level: "error", event: "unhandled_request_error", requestId, method: request.method, path: url.pathname }));
      response = Response.json({ error: "Erro interno.", requestId }, { status: 500 });
    }

    console.log(JSON.stringify({
      level: "info",
      event: "request_completed",
      requestId,
      method: request.method,
      path: url.pathname,
      status: response.status,
      durationMs: Date.now() - startedAt,
    }));
    return secureResponse(response, requestId, url.protocol === "https:");
  },
};

export default worker;
