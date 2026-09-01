const encoder = new TextEncoder();

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseEmailList(value: string): Set<string> {
  return new Set(value.split(",").map(normalizeEmail).filter(Boolean));
}

export function parseHostList(value: string): Set<string> {
  return new Set(value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean));
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

export async function safeSecretEqual(received: string, configured: string): Promise<boolean> {
  if (!received || !configured) return false;
  const [left, right] = await Promise.all([sha256(received), sha256(configured)]);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function sameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function clientAddress(request: Request): string {
  // Only a private ingress may set these headers. Traefik strips/replaces
  // X-Real-IP from untrusted peers; Caddy/Workers set X-Central-Client-IP.
  // Never fall back to a different, potentially client-controlled header.
  const mode = (globalThis as typeof globalThis & { __CENTRAL_PROXY_MODE__?: string }).__CENTRAL_PROXY_MODE__;
  const value = request.headers.get(mode === "traefik" ? "x-real-ip" : "x-central-client-ip")?.trim() || "";
  if (!value || value.length > 45) return "unknown";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    const octets = value.split(".");
    return octets.every((octet) => Number(octet) <= 255 && String(Number(octet)) === octet) ? value : "unknown";
  }
  if (!value.includes(":") || !/^[a-f0-9:.]+$/i.test(value)) return "unknown";
  try {
    return new URL(`http://[${value}]/`).hostname.slice(1, -1);
  } catch {
    return "unknown";
  }
}

export async function opaqueKey(...parts: string[]): Promise<string> {
  const digest = await sha256(parts.join("\u001f"));
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
