import { isRetryableError } from "./http.js";
import { createProviderCircuitBreaker } from "./providerCircuitBreaker.js";
import { createAnthropicProvider } from "./providers/anthropicProvider.js";
import { createGeminiProvider } from "./providers/geminiProvider.js";
import { createOpenAIProvider } from "./providers/openaiProvider.js";

export class ProviderRouterError extends Error {
  constructor(message, attempts = []) {
    super(message);
    this.name = "ProviderRouterError";
    this.attempts = attempts;
  }
}

export function createProviders(config) {
  return {
    openai: createOpenAIProvider(config.providers.openai),
    anthropic: createAnthropicProvider(config.providers.anthropic),
    gemini: createGeminiProvider(config.providers.gemini)
  };
}

function createTimeoutSignal(timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  return {
    signal: controller.signal,
    clear: () => clearTimeout(timeout)
  };
}

export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return false;
  }

  return messages.every(
    (message) =>
      message &&
      ["system", "user", "assistant"].includes(message.role) &&
      typeof message.content === "string" &&
      message.content.trim().length > 0
  );
}

export function createProviderRouter({
  providers,
  providerOrder,
  timeoutMs,
  slowMs = 10000,
  failureThreshold = 2,
  cooldownMs = 60000,
  circuitBreaker,
  logger
}) {
  const breaker =
    circuitBreaker ||
    createProviderCircuitBreaker({
      providerNames: Object.keys(providers),
      failureThreshold,
      cooldownMs,
      slowMs
    });

  return {
    getStatus() {
      return breaker.getStatus();
    },

    async streamChat({ messages, providerOrder: requestProviderOrder, requestId, clientId }) {
      const attempts = [];
      const order = requestProviderOrder?.length ? requestProviderOrder : providerOrder;

      for (const providerName of order) {
        const provider = providers[providerName];

        if (!provider) {
          attempts.push({ provider: providerName, status: "skipped", reason: "unknown_provider" });
          continue;
        }

        if (!provider.isConfigured()) {
          attempts.push({ provider: provider.name, status: "skipped", reason: "missing_api_key" });
          continue;
        }

        if (!provider.streamChat) {
          attempts.push({ provider: provider.name, status: "skipped", reason: "streaming_not_supported" });
          continue;
        }

        const circuitSkip = breaker.getSkip(provider.name);
        if (circuitSkip) {
          attempts.push(circuitSkip);
          continue;
        }

        const timeout = createTimeoutSignal(timeoutMs);
        const startedAt = Date.now();
        let streamCommitted = false;

        try {
          const gen = provider.streamChat({ messages, signal: timeout.signal });

          // Peek at the first chunk — fallback still possible until this resolves
          const first = await gen.next();

          if (first.done) {
            throw new Error("Provider returned an empty stream");
          }

          const latencyMs = Date.now() - startedAt;
          const health = breaker.recordSuccess(provider.name, latencyMs);

          attempts.push({
            provider: provider.name,
            status: health.slow ? "success_slow" : "success",
            latencyMs,
            degraded: health.slow
          });

          logger?.logAttempt({
            requestId,
            clientId,
            provider: provider.name,
            model: provider.model,
            status: "stream_start",
            latencyMs
          });

          streamCommitted = true;

          // Return committed stream — no more fallback possible after this
          async function* committedStream() {
            try {
              yield first.value;
              for await (const chunk of gen) {
                yield chunk;
              }
            } finally {
              timeout.clear();
            }
          }

          return { provider: provider.name, model: provider.model, attempts, stream: committedStream() };
        } catch (error) {
          const retryable = isRetryableError(error);
          const latencyMs = Date.now() - startedAt;
          const reason = error?.name || "ProviderError";
          const health = breaker.recordFailure(provider.name, { retryable, latencyMs, reason });

          attempts.push({
            provider: provider.name,
            status: "failed",
            retryable,
            latencyMs,
            reason,
            circuitOpened: health.opened,
            nextRetryAt: health.openedUntil ? new Date(health.openedUntil).toISOString() : null
          });

          logger?.logAttempt({ requestId, clientId, provider: provider.name, status: "failed", latencyMs, error: reason });

          if (!retryable) {
            throw new ProviderRouterError("Provider failed with a non-retryable error", attempts);
          }
        } finally {
          if (!streamCommitted) {
            timeout.clear();
          }
        }
      }

      throw new ProviderRouterError("No AI provider completed the stream", attempts);
    },

    async chat({ messages, providerOrder: requestProviderOrder, requestId, clientId }) {
      const attempts = [];
      const order = requestProviderOrder?.length ? requestProviderOrder : providerOrder;

      for (const providerName of order) {
        const provider = providers[providerName];

        if (!provider) {
          const attempt = {
            provider: providerName,
            status: "skipped",
            reason: "unknown_provider"
          };
          attempts.push(attempt);
          logger?.logAttempt({ requestId, clientId, ...attempt });
          continue;
        }

        if (!provider.isConfigured()) {
          const attempt = {
            provider: provider.name,
            status: "skipped",
            reason: "missing_api_key"
          };
          attempts.push(attempt);
          logger?.logAttempt({ requestId, clientId, ...attempt });
          continue;
        }

        const circuitSkip = breaker.getSkip(provider.name);
        if (circuitSkip) {
          attempts.push(circuitSkip);
          logger?.logAttempt({ requestId, clientId, ...circuitSkip });
          continue;
        }

        const timeout = createTimeoutSignal(timeoutMs);
        const startedAt = Date.now();

        try {
          const result = await provider.chat({ messages, signal: timeout.signal });
          const latencyMs = Date.now() - startedAt;
          const health = breaker.recordSuccess(provider.name, latencyMs);
          const status = health.slow ? "success_slow" : "success";

          const attempt = {
            provider: provider.name,
            status,
            latencyMs,
            degraded: health.slow,
            nextRetryAt: health.openedUntil ? new Date(health.openedUntil).toISOString() : null
          };
          attempts.push(attempt);

          logger?.logAttempt({
            requestId,
            clientId,
            provider: result.provider,
            model: result.model,
            status,
            latencyMs,
            inputTokens: result.usage?.inputTokens ?? null,
            outputTokens: result.usage?.outputTokens ?? null
          });

          return {
            ...result,
            attempts
          };
        } catch (error) {
          const retryable = isRetryableError(error);
          const latencyMs = Date.now() - startedAt;
          const statusCode = error?.statusCode || error?.details?.providerStatus || null;
          const reason = error?.name || "ProviderError";
          const health = breaker.recordFailure(provider.name, {
            retryable,
            latencyMs,
            reason
          });

          const attempt = {
            provider: provider.name,
            status: "failed",
            retryable,
            latencyMs,
            statusCode,
            reason,
            circuitOpened: health.opened,
            nextRetryAt: health.openedUntil ? new Date(health.openedUntil).toISOString() : null
          };
          attempts.push(attempt);

          logger?.logAttempt({
            requestId,
            clientId,
            provider: provider.name,
            status: "failed",
            latencyMs,
            error: reason
          });

          if (!retryable) {
            throw new ProviderRouterError("Provider failed with a non-retryable error", attempts);
          }
        } finally {
          timeout.clear();
        }
      }

      throw new ProviderRouterError("No AI provider completed the request", attempts);
    }
  };
}
