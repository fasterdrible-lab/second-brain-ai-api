import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createRateLimiter } from "../src/rateLimiter.js";
import { createApp } from "../src/server.js";

// ── unit tests ───────────────────────────────────────────────────────────────

test("consume allows requests within the limit", () => {
  const rl = createRateLimiter({ maxRequests: 3, windowMs: 60000 });

  const r1 = rl.consume("client-a");
  const r2 = rl.consume("client-a");
  const r3 = rl.consume("client-a");

  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 2);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 1);
  assert.equal(r3.allowed, true);
  assert.equal(r3.remaining, 0);
});

test("consume blocks after limit is reached", () => {
  const rl = createRateLimiter({ maxRequests: 2, windowMs: 60000 });

  rl.consume("client-a");
  rl.consume("client-a");
  const blocked = rl.consume("client-a");

  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(typeof blocked.retryAfter, "number");
  assert.ok(blocked.retryAfter > 0);
});

test("window resets after windowMs", () => {
  let t = 1000000;
  const rl = createRateLimiter({ maxRequests: 1, windowMs: 5000, now: () => t });

  rl.consume("client-a");
  const blocked = rl.consume("client-a");
  assert.equal(blocked.allowed, false);

  t += 5001;
  const allowed = rl.consume("client-a");
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.remaining, 0);
});

test("counters are isolated per client", () => {
  const rl = createRateLimiter({ maxRequests: 1, windowMs: 60000 });

  const a = rl.consume("client-a");
  const b = rl.consume("client-b");

  assert.equal(a.allowed, true);
  assert.equal(b.allowed, true);

  const a2 = rl.consume("client-a");
  assert.equal(a2.allowed, false);

  const b2 = rl.consume("client-b");
  assert.equal(b2.allowed, false);
});

test("retryAfter is the ceiling of remaining seconds in the window", () => {
  let t = 1000000;
  const rl = createRateLimiter({ maxRequests: 1, windowMs: 10000, now: () => t });

  rl.consume("client-a");
  t += 3001;

  const blocked = rl.consume("client-a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 7);
});

// ── integration test via HTTP ────────────────────────────────────────────────

function listen(app) {
  app.listen(0, "127.0.0.1");
  return once(app, "listening").then(() => {
    const { address, port } = app.address();
    return `http://${address}:${port}`;
  });
}

function close(app) {
  return new Promise((resolve, reject) => app.close((err) => (err ? reject(err) : resolve())));
}

test("POST /api/ai/chat returns 429 when rate limit exceeded", async () => {
  let consumed = 0;
  const mockRateLimiter = {
    consume() {
      consumed += 1;
      if (consumed > 1) {
        return { allowed: false, limit: 1, remaining: 0, retryAfter: 60, resetAt: Date.now() + 60000 };
      }
      return { allowed: true, limit: 1, remaining: 0, resetAt: Date.now() + 60000 };
    }
  };

  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      rateLimitMaxRequests: 1,
      rateLimitWindowMs: 60000,
      providers: {
        openai: { apiKey: "", model: "m" },
        anthropic: { apiKey: "", model: "m" },
        gemini: { apiKey: "", model: "m" }
      }
    },
    router: {
      async chat() {
        return { provider: "openai", model: "m", content: "ok", usage: null, attempts: [] };
      }
    },
    rateLimiter: mockRateLimiter
  });

  const baseUrl = await listen(app);

  try {
    const headers = { "content-type": "application/json", "x-api-password": "test" };
    const body = JSON.stringify({ messages: [{ role: "user", content: "Hello" }] });

    const first = await fetch(`${baseUrl}/api/ai/chat`, { method: "POST", headers, body });
    assert.equal(first.status, 200);

    const second = await fetch(`${baseUrl}/api/ai/chat`, { method: "POST", headers, body });
    assert.equal(second.status, 429);

    const payload = await second.json();
    assert.equal(payload.error, "Too many requests");
    assert.equal(typeof payload.retryAfter, "number");
    assert.equal(second.headers.get("retry-after"), "60");
    assert.equal(second.headers.get("x-ratelimit-limit"), "1");
    assert.equal(second.headers.get("x-ratelimit-remaining"), "0");
  } finally {
    await close(app);
  }
});
