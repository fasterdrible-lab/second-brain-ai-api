import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../src/server.js";

function listen(app) {
  app.listen(0, "127.0.0.1");
  return once(app, "listening").then(() => {
    const address = app.address();
    return `http://${address.address}:${address.port}`;
  });
}

function close(app) {
  return new Promise((resolve, reject) => {
    app.close((error) => (error ? reject(error) : resolve()));
  });
}

test("GET /health returns provider status without secrets", async () => {
  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      providers: {
        openai: { apiKey: "secret", model: "model-a" },
        anthropic: { apiKey: "", model: "model-b" },
        gemini: { apiKey: "", model: "model-c" }
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.providers.openai.configured, true);
    assert.equal(body.providerRuntime.openai.state, "available");
    assert.equal(JSON.stringify(body).includes("secret"), false);
  } finally {
    await close(app);
  }
});

test("POST /api/ai/chat requires password", async () => {
  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      providers: {
        openai: { apiKey: "", model: "model-a" },
        anthropic: { apiKey: "", model: "model-b" },
        gemini: { apiKey: "", model: "model-c" }
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
    });

    assert.equal(response.status, 401);
  } finally {
    await close(app);
  }
});

test("POST /api/ai/chat returns normalized router response", async () => {
  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      providers: {
        openai: { apiKey: "", model: "model-a" },
        anthropic: { apiKey: "", model: "model-b" },
        gemini: { apiKey: "", model: "model-c" }
      }
    },
    router: {
      async chat() {
        return {
          provider: "openai",
          model: "model-a",
          content: "ok",
          usage: null,
          attempts: [{ provider: "openai", status: "success", latencyMs: 1 }]
        };
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-password": "test"
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.provider, "openai");
    assert.equal(body.content, "ok");
    assert.equal(Array.isArray(body.attempts), true);
  } finally {
    await close(app);
  }
});

test("GET /api/ai/providers returns runtime status with auth", async () => {
  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai", "anthropic"],
      providerTimeoutMs: 1000,
      providerSlowMs: 100,
      providerFailureThreshold: 2,
      providerCooldownMs: 60000,
      providers: {
        openai: { apiKey: "secret", model: "model-a" },
        anthropic: { apiKey: "", model: "model-b" },
        gemini: { apiKey: "", model: "model-c" }
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/api/ai/providers`, {
      headers: { "x-api-password": "test" }
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.providerOrder, ["openai", "anthropic"]);
    assert.equal(body.configured.openai.configured, true);
    assert.equal(body.runtime.openai.state, "available");
    assert.equal(JSON.stringify(body).includes("secret"), false);
  } finally {
    await close(app);
  }
});
