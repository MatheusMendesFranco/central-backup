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
  return request.headers.get("x-central-client-ip")?.trim() || "unknown";
}

export async function opaqueKey(...parts: string[]): Promise<string> {
  const digest = await sha256(parts.join("\u001f"));
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
