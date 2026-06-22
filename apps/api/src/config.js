const DEFAULT_PROVIDER_ORDER = ["openai", "anthropic", "gemini"];

function readProviderOrder(value = process.env.AI_PROVIDER_ORDER) {
  if (!value) return DEFAULT_PROVIDER_ORDER;

  return value
    .split(",")
    .map((provider) => provider.trim().toLowerCase())
    .filter(Boolean);
}

function readNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env = process.env) {
  return {
    port: readNumber(env.PORT, 3333),
    authPassword: env.AUTH_PASSWORD || "",
    providerOrder: readProviderOrder(env.AI_PROVIDER_ORDER),
    providerTimeoutMs: readNumber(env.AI_PROVIDER_TIMEOUT_MS, 30000),
    providerSlowMs: readNumber(env.AI_PROVIDER_SLOW_MS, 10000),
    providerFailureThreshold: readNumber(env.AI_PROVIDER_FAILURE_THRESHOLD, 2),
    providerCooldownMs: readNumber(env.AI_PROVIDER_COOLDOWN_MS, 60000),
    rateLimitMaxRequests: readNumber(env.RATE_LIMIT_MAX_REQUESTS, 60),
    rateLimitWindowMs: readNumber(env.RATE_LIMIT_WINDOW_MS, 60000),
    providers: {
      openai: {
        apiKey: env.OPENAI_API_KEY || "",
        model: env.OPENAI_MODEL || "gpt-4o-mini"
      },
      anthropic: {
        apiKey: env.ANTHROPIC_API_KEY || "",
        model: env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest"
      },
      gemini: {
        apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY || env.GEMINI_API_KEY || "",
        model: env.GEMINI_MODEL || "gemini-1.5-flash"
      }
    }
  };
}

export function getProviderStatus(config) {
  return Object.fromEntries(
    Object.entries(config.providers).map(([name, provider]) => [
      name,
      {
        configured: Boolean(provider.apiKey),
        model: provider.model
      }
    ])
  );
}
