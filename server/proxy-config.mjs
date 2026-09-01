// Trust is selected by the deployment, never by an HTTP request.
export function validateProxyConfig(env) {
  const mode = env.CENTRAL_PROXY_MODE || "caddy";
  if (!["caddy", "traefik"].includes(mode)) throw new Error("CENTRAL_PROXY_MODE deve ser caddy ou traefik.");
  if (mode === "traefik") {
    const hosts = (env.VINEXT_TRUSTED_HOSTS || "").split(",").map((host) => host.trim());
    if (env.VINEXT_TRUST_PROXY !== "1" || !hosts.length || hosts.some((host) => !/^[a-z0-9.-]+(?::[0-9]{1,5})?$/i.test(host))) {
      throw new Error("Traefik exige VINEXT_TRUST_PROXY=1 e VINEXT_TRUSTED_HOSTS explícitos, sem wildcard ou URL.");
    }
    if ((env.CENTRAL_COOKIE_SECURE || "true") !== "true") throw new Error("Traefik exige cookies Secure e HTTPS no proxy.");
  }
  return mode;
}
