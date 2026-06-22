import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { getProviderStatus, loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { readLogStats, VALID_WINDOWS } from "./logReader.js";
import { createProviderRouter, createProviders, ProviderRouterError, validateMessages } from "./providerRouter.js";
import { createRateLimiter } from "./rateLimiter.js";

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;

      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        request.destroy();
      }
    });

    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });

    request.on("error", reject);
  });
}

function normalizeProviderOrder(providerOrder) {
  if (!Array.isArray(providerOrder)) return null;

  return providerOrder
    .map((provider) => String(provider).trim().toLowerCase())
    .filter(Boolean);
}

function requireAuth(request, clients) {
  const password = request.headers["x-api-password"] || "";
  if (clients.size === 0) {
    return { ok: false, statusCode: 503, message: "No auth clients configured" };
  }
  const clientId = clients.get(password);
  if (!clientId) {
    return { ok: false, statusCode: 401, message: "Invalid API password" };
  }
  return { ok: true, clientId };
}

export function createApp({ config = loadConfig(), router, logger, rateLimiter } = {}) {
  // Support legacy config.authPassword from tests; production config always has clients.
  const clients = config.clients instanceof Map
    ? config.clients
    : new Map(config.authPassword ? [[config.authPassword, "default"]] : []);

  const providers = createProviders(config);
  const appLogger = logger ?? createLogger();
  const appRateLimiter =
    rateLimiter ??
    createRateLimiter({
      maxRequests: config.rateLimitMaxRequests,
      windowMs: config.rateLimitWindowMs
    });
  const providerRouter =
    router ||
    createProviderRouter({
      providers,
      providerOrder: config.providerOrder,
      timeoutMs: config.providerTimeoutMs,
      slowMs: config.providerSlowMs,
      failureThreshold: config.providerFailureThreshold,
      cooldownMs: config.providerCooldownMs,
      logger: appLogger
    });

  return createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const requestId = request.headers["x-request-id"] || randomUUID();

    if (request.method === "GET" && url.pathname === "/health") {
      sendJson(response, 200, {
        status: "ok",
        service: "second-brain-ai-api",
        authConfigured: Boolean(config.authPassword),
        providers: getProviderStatus(config),
        providerRuntime: providerRouter.getStatus?.() || {}
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/ai/providers") {
      const auth = requireAuth(request, clients);

      if (!auth.ok) {
        sendJson(response, auth.statusCode, { error: auth.message, requestId });
        return;
      }

      const rl = appRateLimiter.consume(auth.clientId);
      if (!rl.allowed) {
        sendJson(
          response,
          429,
          { error: "Too many requests", requestId, retryAfter: rl.retryAfter },
          {
            "retry-after": String(rl.retryAfter),
            "x-ratelimit-limit": String(rl.limit),
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.ceil(rl.resetAt / 1000))
          }
        );
        return;
      }

      sendJson(response, 200, {
        requestId,
        providerOrder: config.providerOrder,
        configured: getProviderStatus(config),
        runtime: providerRouter.getStatus?.() || {}
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/ai/chat") {
      const auth = requireAuth(request, clients);

      if (!auth.ok) {
        sendJson(response, auth.statusCode, { error: auth.message, requestId });
        return;
      }

      const rl = appRateLimiter.consume(auth.clientId);
      if (!rl.allowed) {
        sendJson(
          response,
          429,
          { error: "Too many requests", requestId, retryAfter: rl.retryAfter },
          {
            "retry-after": String(rl.retryAfter),
            "x-ratelimit-limit": String(rl.limit),
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.ceil(rl.resetAt / 1000))
          }
        );
        return;
      }

      try {
        const body = await readJsonBody(request);

        if (!validateMessages(body.messages)) {
          sendJson(response, 400, {
            error: "Invalid messages payload",
            requestId
          });
          return;
        }

        const result = await providerRouter.chat({
          messages: body.messages,
          providerOrder: normalizeProviderOrder(body.providerOrder),
          requestId,
          clientId: auth.clientId
        });

        sendJson(response, 200, {
          requestId,
          provider: result.provider,
          model: result.model,
          content: result.content,
          usage: result.usage,
          attempts: result.attempts
        });
      } catch (error) {
        if (error instanceof ProviderRouterError) {
          sendJson(response, 502, {
            error: error.message,
            requestId,
            attempts: error.attempts
          });
          return;
        }

        sendJson(response, error.statusCode || 500, {
          error: error.message || "Unexpected server error",
          requestId
        });
      }

      return;
    }

    if (request.method === "POST" && url.pathname === "/api/ai/chat/stream") {
      const auth = requireAuth(request, clients);

      if (!auth.ok) {
        sendJson(response, auth.statusCode, { error: auth.message, requestId });
        return;
      }

      const rl = appRateLimiter.consume(auth.clientId);
      if (!rl.allowed) {
        sendJson(
          response,
          429,
          { error: "Too many requests", requestId, retryAfter: rl.retryAfter },
          {
            "retry-after": String(rl.retryAfter),
            "x-ratelimit-limit": String(rl.limit),
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.ceil(rl.resetAt / 1000))
          }
        );
        return;
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendJson(response, error.statusCode || 400, { error: error.message, requestId });
        return;
      }

      if (!validateMessages(body.messages)) {
        sendJson(response, 400, { error: "Invalid messages payload", requestId });
        return;
      }

      let streamStarted = false;

      try {
        const result = await providerRouter.streamChat({
          messages: body.messages,
          providerOrder: normalizeProviderOrder(body.providerOrder),
          requestId,
          clientId: auth.clientId
        });

        response.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
          connection: "keep-alive",
          "x-request-id": requestId,
          "x-provider": result.provider
        });
        streamStarted = true;

        for await (const event of result.stream) {
          if (response.destroyed) break;
          response.write(`data: ${JSON.stringify(event)}\n\n`);
        }

        response.end();
      } catch (error) {
        if (streamStarted) {
          try {
            response.write(`data: ${JSON.stringify({ type: "error", error: "Stream failed" })}\n\n`);
          } catch {}
          response.end();
        } else if (error instanceof ProviderRouterError) {
          sendJson(response, 502, { error: error.message, requestId, attempts: error.attempts });
        } else {
          sendJson(response, error.statusCode || 502, {
            error: error.message || "Stream failed",
            requestId
          });
        }
      }

      return;
    }

    if (request.method === "GET" && url.pathname === "/api/ai/logs/stats") {
      const auth = requireAuth(request, clients);
      if (!auth.ok) {
        sendJson(response, auth.statusCode, { error: auth.message, requestId });
        return;
      }

      const rl = appRateLimiter.consume(auth.clientId);
      if (!rl.allowed) {
        sendJson(
          response,
          429,
          { error: "Too many requests", requestId, retryAfter: rl.retryAfter },
          {
            "retry-after": String(rl.retryAfter),
            "x-ratelimit-limit": String(rl.limit),
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.ceil(rl.resetAt / 1000))
          }
        );
        return;
      }

      const window = url.searchParams.get("window") || "24h";
      if (!VALID_WINDOWS.includes(window)) {
        sendJson(response, 400, {
          error: `Invalid window parameter. Accepted: ${VALID_WINDOWS.join(", ")}`,
          requestId
        });
        return;
      }

      const stats = await readLogStats({ window });
      sendJson(response, 200, { requestId, ...stats });
      return;
    }

    sendJson(response, 404, {
      error: "Not found",
      requestId
    });
  });
}
