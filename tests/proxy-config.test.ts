import assert from "node:assert/strict";
import test from "node:test";
import { clientAddress } from "../lib/security/request.ts";
import { validateProxyConfig } from "../server/proxy-config.mjs";

test("proxy mode is explicit and Traefik requires bounded host trust and secure cookies", () => {
  assert.equal(validateProxyConfig({}), "caddy");
  assert.throws(() => validateProxyConfig({ CENTRAL_PROXY_MODE: "auto" }));
  const valid = { CENTRAL_PROXY_MODE: "traefik", VINEXT_TRUST_PROXY: "1", VINEXT_TRUSTED_HOSTS: "crm.example.com" };
  assert.equal(validateProxyConfig(valid), "traefik");
  for (const host of ["", "*", "*.example.com", "https://crm.example.com", "crm.example.com,", "example.com/user", "user@example.com"]) {
    assert.throws(() => validateProxyConfig({ ...valid, VINEXT_TRUSTED_HOSTS: host }));
  }
  assert.throws(() => validateProxyConfig({ ...valid, VINEXT_TRUST_PROXY: "0" }));
  assert.throws(() => validateProxyConfig({ ...valid, CENTRAL_COOKIE_SECURE: "false" }));
});

test("client address uses only the ingress-owned header and canonical IPs", () => {
  const runtime = globalThis as typeof globalThis & { __CENTRAL_PROXY_MODE__?: string };
  const previous = runtime.__CENTRAL_PROXY_MODE__;
  try {
    const address = (headers: Record<string, string>) => clientAddress(new Request("https://crm.example.com", { headers }));
    const spoofed = { "x-central-client-ip": "203.0.113.1", "x-forwarded-for": "203.0.113.2", "cf-connecting-ip": "203.0.113.3" };
    runtime.__CENTRAL_PROXY_MODE__ = "traefik";
    assert.equal(address(spoofed), "unknown");
    assert.equal(address({ ...spoofed, "x-real-ip": "198.51.100.1" }), "198.51.100.1");
    assert.equal(address({ "x-real-ip": "2001:0DB8:0:0:0:0:0:1" }), "2001:db8::1");
    assert.equal(address({ "x-real-ip": "::ffff:192.0.2.1" }), "::ffff:c000:201");
    for (const value of ["", "host.example", "1.2.3.4, 5.6.7.8", "1.2.3.4:80", "256.2.3.4", "01.2.3.4", "::1%lo", "[::1]", "1:2:3", "a".repeat(46)]) {
      assert.equal(address({ ...spoofed, "x-real-ip": value }), "unknown", value);
    }
    for (const mode of [undefined, "caddy"]) {
      runtime.__CENTRAL_PROXY_MODE__ = mode;
      assert.equal(address({ ...spoofed, "x-real-ip": "198.51.100.1" }), "203.0.113.1");
      assert.equal(address({ "x-real-ip": "198.51.100.1" }), "unknown");
    }
  } finally {
    if (previous === undefined) delete runtime.__CENTRAL_PROXY_MODE__;
    else runtime.__CENTRAL_PROXY_MODE__ = previous;
  }
});
