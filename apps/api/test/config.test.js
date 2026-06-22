import assert from "node:assert/strict";
import { test } from "node:test";
import { parseClients } from "../src/config.js";

test("parseClients returns empty map when no env vars are set", () => {
  const clients = parseClients({});
  assert.equal(clients.size, 0);
});

test("parseClients uses AUTH_PASSWORD as single default client", () => {
  const clients = parseClients({ AUTH_PASSWORD: "secret" });
  assert.equal(clients.size, 1);
  assert.equal(clients.get("secret"), "default");
});

test("parseClients parses AUTH_CLIENTS into id:password pairs", () => {
  const clients = parseClients({ AUTH_CLIENTS: "obsidian:pass1,mcp:pass2" });
  assert.equal(clients.size, 2);
  assert.equal(clients.get("pass1"), "obsidian");
  assert.equal(clients.get("pass2"), "mcp");
});

test("parseClients ignores AUTH_PASSWORD when AUTH_CLIENTS is set", () => {
  const clients = parseClients({ AUTH_CLIENTS: "obsidian:pass1", AUTH_PASSWORD: "legacy" });
  assert.equal(clients.size, 1);
  assert.equal(clients.get("pass1"), "obsidian");
  assert.ok(!clients.has("legacy"));
});

test("parseClients skips malformed pairs without colon or empty id/password", () => {
  const clients = parseClients({ AUTH_CLIENTS: "good:ok,bad,also-bad:,  :empty" });
  assert.equal(clients.size, 1);
  assert.equal(clients.get("ok"), "good");
});

test("parseClients falls back to AUTH_PASSWORD when AUTH_CLIENTS has no valid pairs", () => {
  const clients = parseClients({ AUTH_CLIENTS: "malformed,,", AUTH_PASSWORD: "fallback" });
  assert.equal(clients.size, 1);
  assert.equal(clients.get("fallback"), "default");
});

test("parseClients handles passwords containing colons (only first colon is the delimiter)", () => {
  const clients = parseClients({ AUTH_CLIENTS: "admin:pass:with:colons" });
  assert.equal(clients.size, 1);
  assert.equal(clients.get("pass:with:colons"), "admin");
});
