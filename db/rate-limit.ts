import { getRawDb } from ".";
import { opaqueKey } from "@/lib/security/request";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
};

export async function consumeRateLimit(input: {
  action: string;
  identity: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = input.windowSeconds * 1000;
  const windowNumber = Math.floor(now / windowMs);
  const key = await opaqueKey(input.action, input.identity, String(windowNumber));
  const expiresAt = new Date((windowNumber + 1) * windowMs).toISOString();
  const result = await getRawDb().prepare(`
    INSERT INTO security_rate_limits (key, action, count, expires_at, created_at, updated_at)
    VALUES (?, ?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET count = count + 1, updated_at = CURRENT_TIMESTAMP
    RETURNING count
  `).bind(key, input.action, expiresAt).first<{ count: number }>();
  const count = Number(result?.count || input.limit + 1);
  const retryAfterSeconds = Math.max(1, Math.ceil(((windowNumber + 1) * windowMs - now) / 1000));
  return {
    allowed: count <= input.limit,
    limit: input.limit,
    remaining: Math.max(0, input.limit - count),
    retryAfterSeconds,
  };
}

export function rateLimitedResponse(result: RateLimitResult): Response {
  return Response.json(
    { error: "Muitas tentativas. Aguarde antes de tentar novamente." },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "RateLimit-Limit": String(result.limit),
        "RateLimit-Remaining": String(result.remaining),
      },
    },
  );
}
