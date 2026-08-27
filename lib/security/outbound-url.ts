export type WhatsAppProvider = "evolution" | "meta";

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV6_LITERAL = /^\[?[0-9a-f:]+\]?$/i;

function normalizedHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
}

function isIpLiteral(hostname: string): boolean {
  const host = normalizedHost(hostname);
  if (IPV4_LITERAL.test(host)) {
    return host.split(".").every((part) => Number(part) >= 0 && Number(part) <= 255);
  }
  return host.includes(":") && IPV6_LITERAL.test(host);
}

export function validatedHttpsEndpoint(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("invalid_https_endpoint");
  }
  const hostname = normalizedHost(url.hostname);
  if (
    url.protocol !== "https:"
    || !hostname
    || url.username
    || url.password
    || (url.port && url.port !== "443")
    || url.hash
    || hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || isIpLiteral(hostname)
  ) throw new Error("invalid_https_endpoint");
  return url.toString();
}

export function validatedProviderBase(
  value: string,
  provider: WhatsAppProvider,
  evolutionAllowedHosts: ReadonlySet<string>,
): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("invalid_provider_url");
  }

  const hostname = normalizedHost(url.hostname);
  if (
    url.protocol !== "https:"
    || !hostname
    || url.username
    || url.password
    || (url.port && url.port !== "443")
    || url.search
    || url.hash
    || hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || isIpLiteral(hostname)
  ) {
    throw new Error("invalid_provider_url");
  }

  if (provider === "meta") {
    if (hostname !== "graph.facebook.com") throw new Error("provider_host_not_allowed");
  } else {
    const allowlist = new Set(Array.from(evolutionAllowedHosts, normalizedHost).filter(Boolean));
    if (!allowlist.size || !allowlist.has(hostname)) throw new Error("provider_host_not_allowed");
  }

  return url.toString().replace(/\/$/, "");
}

export function providerFetchInit(init: RequestInit): RequestInit {
  return {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  };
}
