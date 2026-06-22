import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { parseSSELines } from "../src/sseParser.js";
import { createApp } from "../src/server.js";

// ── unit: SSE parser ──────────────────────────────────────────────────────────

function bodyFromLines(lines) {
  const encoded = lines.map((l) => new TextEncoder().encode(l));
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < encoded.length) controller.enqueue(encoded[i++]);
      else controller.close();
    }
  });
}

async function collectLines(body) {
  const out = [];
  for await (const line of parseSSELines(body)) out.push(line);
  return out;
}

test("parseSSELines extracts data values from SSE stream", async () => {
  const body = bodyFromLines([
    "data: hello\n",
    "data: world\n",
    "\n"
  ]);
  assert.deepEqual(await collectLines(body), ["hello", "world"]);
});

test("parseSSELines handles CRLF line endings", async () => {
  const body = bodyFromLines(["data: line1\r\n", "data: line2\r\n"]);
  assert.deepEqual(await collectLines(body), ["line1", "line2"]);
});

test("parseSSELines ignores non-data lines (event:, comment, blank)", async () => {
  const body = bodyFromLines([
    ": this is a comment\n",
    "event: ping\n",
    "data: content\n",
    "\n",
    "data: \n"       // empty data value — still yielded
  ]);
  const lines = await collectLines(body);
  assert.deepEqual(lines, ["content", ""]);
});

test("parseSSELines handles data split across multiple chunks", async () => {
  // Each array element is a separate chunk arriving from the network
  const body = bodyFromLines([
    "data: firs",
    "t\ndata: se",
    "cond\n"
  ]);
  assert.deepEqual(await collectLines(body), ["first", "second"]);
});

test("parseSSELines ignores [DONE] sentinel (not its job — caller decides)", async () => {
  const body = bodyFromLines(["data: [DONE]\n"]);
  assert.deepEqual(await collectLines(body), ["[DONE]"]);
});

// ── integration: streaming endpoint via HTTP ──────────────────────────────────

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

test("POST /api/ai/chat/stream pipes SSE events from mock router", async () => {
  async function* mockStream() {
    yield { type: "delta", content: "Hello" };
    yield { type: "delta", content: " world" };
    yield { type: "done", provider: "openai", model: "gpt-4o-mini", usage: { inputTokens: 5, outputTokens: 2 } };
  }

  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      rateLimitMaxRequests: 100,
      rateLimitWindowMs: 60000,
      providers: {
        openai: { apiKey: "", model: "m" },
        anthropic: { apiKey: "", model: "m" },
        gemini: { apiKey: "", model: "m" }
      }
    },
    router: {
      async chat() {},
      async streamChat() {
        return { provider: "openai", model: "gpt-4o-mini", attempts: [], stream: mockStream() };
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/api/ai/chat/stream`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-password": "test" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
    });

    assert.equal(response.status, 200);
    assert.ok(response.headers.get("content-type").includes("text/event-stream"));
    assert.equal(response.headers.get("x-provider"), "openai");

    const text = await response.text();
    const events = text
      .split("\n\n")
      .filter(Boolean)
      .map((block) => {
        const line = block.trim();
        assert.ok(line.startsWith("data: "), `Expected data: prefix, got: ${line}`);
        return JSON.parse(line.slice(6));
      });

    assert.equal(events[0].type, "delta");
    assert.equal(events[0].content, "Hello");
    assert.equal(events[1].type, "delta");
    assert.equal(events[1].content, " world");
    assert.equal(events[2].type, "done");
    assert.equal(events[2].provider, "openai");
  } finally {
    await close(app);
  }
});

test("POST /api/ai/chat/stream returns 502 when all providers fail before first chunk", async () => {
  const { ProviderRouterError } = await import("../src/providerRouter.js");

  const app = createApp({
    config: {
      authPassword: "test",
      providerOrder: ["openai"],
      providerTimeoutMs: 1000,
      rateLimitMaxRequests: 100,
      rateLimitWindowMs: 60000,
      providers: {
        openai: { apiKey: "", model: "m" },
        anthropic: { apiKey: "", model: "m" },
        gemini: { apiKey: "", model: "m" }
      }
    },
    router: {
      async chat() {},
      async streamChat() {
        throw new ProviderRouterError("No provider available", []);
      }
    }
  });

  const baseUrl = await listen(app);

  try {
    const response = await fetch(`${baseUrl}/api/ai/chat/stream`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-password": "test" },
      body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
    });

    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.error, "No provider available");
  } finally {
    await close(app);
  }
});
