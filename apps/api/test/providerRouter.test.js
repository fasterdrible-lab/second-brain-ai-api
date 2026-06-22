import assert from "node:assert/strict";
import { test } from "node:test";
import { createProviderRouter, ProviderRouterError, validateMessages } from "../src/providerRouter.js";

function provider({ name, configured = true, response, error, delayMs = 0 }) {
  return {
    name,
    model: `${name}-model`,
    isConfigured() {
      return configured;
    },
    async chat() {
      if (delayMs) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (error) throw error;
      return response || { provider: name, model: `${name}-model`, content: "ok", usage: null };
    }
  };
}

test("validateMessages accepts supported chat messages", () => {
  assert.equal(
    validateMessages([
      { role: "system", content: "You are helpful" },
      { role: "user", content: "Hello" }
    ]),
    true
  );
});

test("validateMessages rejects empty or malformed payloads", () => {
  assert.equal(validateMessages([]), false);
  assert.equal(validateMessages([{ role: "admin", content: "Hello" }]), false);
  assert.equal(validateMessages([{ role: "user", content: "" }]), false);
});

test("router skips unconfigured providers and uses the next configured one", async () => {
  const router = createProviderRouter({
    timeoutMs: 1000,
    providerOrder: ["openai", "anthropic"],
    providers: {
      openai: provider({ name: "openai", configured: false }),
      anthropic: provider({ name: "anthropic" })
    }
  });

  const result = await router.chat({
    messages: [{ role: "user", content: "Hello" }]
  });

  assert.equal(result.provider, "anthropic");
  assert.deepEqual(
    result.attempts.map((attempt) => attempt.status),
    ["skipped", "success"]
  );
});

test("router falls back after retryable provider error", async () => {
  const retryableError = Object.assign(new Error("rate limited"), { statusCode: 429 });
  const router = createProviderRouter({
    timeoutMs: 1000,
    providerOrder: ["openai", "anthropic"],
    providers: {
      openai: provider({ name: "openai", error: retryableError }),
      anthropic: provider({ name: "anthropic", response: { provider: "anthropic", model: "claude", content: "fallback" } })
    }
  });

  const result = await router.chat({
    messages: [{ role: "user", content: "Hello" }]
  });

  assert.equal(result.provider, "anthropic");
  assert.equal(result.content, "fallback");
  assert.equal(result.attempts[0].retryable, true);
});

test("router stops on non-retryable provider error", async () => {
  const nonRetryableError = Object.assign(new Error("bad request"), { statusCode: 400 });
  const router = createProviderRouter({
    timeoutMs: 1000,
    providerOrder: ["openai", "anthropic"],
    providers: {
      openai: provider({ name: "openai", error: nonRetryableError }),
      anthropic: provider({ name: "anthropic" })
    }
  });

  await assert.rejects(
    () => router.chat({ messages: [{ role: "user", content: "Hello" }] }),
    (error) => {
      assert.ok(error instanceof ProviderRouterError);
      assert.equal(error.attempts.length, 1);
      assert.equal(error.attempts[0].retryable, false);
      return true;
    }
  );
});

test("router opens circuit after retryable failures and skips provider on next request", async () => {
  let currentTime = 1710000000000;
  const retryableError = Object.assign(new Error("out of credits"), { statusCode: 429 });
  const circuitBreaker = {
    states: new Map(),
    getSkip(providerName) {
      const state = this.states.get(providerName);
      if (state?.openedUntil && state.openedUntil > currentTime) {
        return {
          provider: providerName,
          status: "skipped",
          reason: "circuit_open",
          nextRetryAt: new Date(state.openedUntil).toISOString()
        };
      }
      return null;
    },
    recordSuccess(providerName, latencyMs) {
      this.states.set(providerName, { openedUntil: null, latencyMs });
      return { slow: false, openedUntil: null };
    },
    recordFailure(providerName) {
      const openedUntil = currentTime + 60000;
      this.states.set(providerName, { openedUntil });
      return { opened: true, openedUntil };
    },
    getStatus() {
      return Object.fromEntries(this.states);
    }
  };

  const router = createProviderRouter({
    timeoutMs: 1000,
    providerOrder: ["openai", "anthropic"],
    circuitBreaker,
    providers: {
      openai: provider({ name: "openai", error: retryableError }),
      anthropic: provider({ name: "anthropic" })
    }
  });

  const first = await router.chat({
    messages: [{ role: "user", content: "Hello" }]
  });
  const second = await router.chat({
    messages: [{ role: "user", content: "Hello again" }]
  });

  assert.equal(first.provider, "anthropic");
  assert.equal(first.attempts[0].circuitOpened, true);
  assert.equal(second.provider, "anthropic");
  assert.equal(second.attempts[0].reason, "circuit_open");
});

test("router marks slow success as degraded and opens cooldown for later requests", async () => {
  const router = createProviderRouter({
    timeoutMs: 1000,
    slowMs: 1,
    failureThreshold: 1,
    cooldownMs: 60000,
    providerOrder: ["openai", "anthropic"],
    providers: {
      openai: provider({ name: "openai", delayMs: 5, response: { provider: "openai", model: "slow", content: "slow ok" } }),
      anthropic: provider({ name: "anthropic", response: { provider: "anthropic", model: "fast", content: "fast ok" } })
    }
  });

  const first = await router.chat({
    messages: [{ role: "user", content: "Hello" }]
  });
  const second = await router.chat({
    messages: [{ role: "user", content: "Hello again" }]
  });

  assert.equal(first.provider, "openai");
  assert.equal(first.attempts[0].status, "success_slow");
  assert.equal(first.attempts[0].degraded, true);
  assert.equal(second.provider, "anthropic");
  assert.equal(second.attempts[0].reason, "circuit_open");
});
