import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_LOG_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "logs",
  "attempts.ndjson"
);

// Milliseconds per named window; null means no time filter
const WINDOW_MS = {
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  all: null
};

export const VALID_WINDOWS = Object.keys(WINDOW_MS);

function makeProviderBucket() {
  return {
    requests: 0,
    successes: 0,
    errors: 0,
    skipped: 0,
    inputTokens: 0,
    outputTokens: 0,
    _latencySum: 0,
    _latencyCount: 0
  };
}

function finalizeProviders(providers) {
  const out = {};
  for (const [name, ps] of Object.entries(providers)) {
    out[name] = {
      requests: ps.requests,
      successes: ps.successes,
      errors: ps.errors,
      skipped: ps.skipped,
      inputTokens: ps.inputTokens,
      outputTokens: ps.outputTokens,
      avgLatencyMs: ps._latencyCount > 0 ? Math.round(ps._latencySum / ps._latencyCount) : 0
    };
  }
  return out;
}

// Opens logFile without throwing — returns false if the file is unavailable.
async function tryOpen(logFile) {
  const stream = createReadStream(logFile, { encoding: "utf8" });
  const opened = await new Promise((resolve) => {
    stream.once("open", () => resolve(true));
    stream.once("error", () => resolve(false));
  });
  return opened ? stream : null;
}

/**
 * Reads attempts.ndjson and returns aggregated usage stats.
 *
 * @param {object} opts
 * @param {string} [opts.logFile]
 * @param {"1h"|"24h"|"7d"|"30d"|"all"} [opts.window="24h"]
 * @param {number} [opts.now] - injectable for tests
 */
export async function readLogStats({ logFile = DEFAULT_LOG_FILE, window = "24h", now = Date.now() } = {}) {
  const windowMs = WINDOW_MS[window];
  const since = windowMs != null ? new Date(now - windowMs) : null;

  const providers = {};
  const models = {};
  const totals = { requests: 0, successes: 0, errors: 0, inputTokens: 0, outputTokens: 0 };

  const stream = await tryOpen(logFile);
  if (!stream) {
    return { window, since: since?.toISOString() ?? null, providers, models, totals };
  }

  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }

    if (since && entry.ts) {
      const entryTime = new Date(entry.ts);
      if (Number.isNaN(entryTime.getTime()) || entryTime < since) continue;
    }

    const provider = typeof entry.provider === "string" ? entry.provider : "unknown";
    const model = typeof entry.model === "string" ? entry.model : null;
    const status = typeof entry.status === "string" ? entry.status : "unknown";

    if (!providers[provider]) providers[provider] = makeProviderBucket();
    const ps = providers[provider];
    ps.requests++;
    totals.requests++;

    if (status === "success" || status === "success_slow" || status === "stream_start") {
      ps.successes++;
      totals.successes++;
    } else if (status === "skipped") {
      ps.skipped++;
    } else {
      ps.errors++;
      totals.errors++;
    }

    if (typeof entry.inputTokens === "number") {
      ps.inputTokens += entry.inputTokens;
      totals.inputTokens += entry.inputTokens;
    }
    if (typeof entry.outputTokens === "number") {
      ps.outputTokens += entry.outputTokens;
      totals.outputTokens += entry.outputTokens;
    }
    if (typeof entry.latencyMs === "number") {
      ps._latencySum += entry.latencyMs;
      ps._latencyCount++;
    }

    if (model) {
      if (!models[model]) models[model] = { requests: 0 };
      models[model].requests++;
    }
  }

  return {
    window,
    since: since?.toISOString() ?? null,
    providers: finalizeProviders(providers),
    models,
    totals
  };
}
