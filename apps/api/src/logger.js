import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_LOG_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "logs",
  "attempts.ndjson"
);

export function createLogger({ logFile = DEFAULT_LOG_FILE } = {}) {
  const dir = dirname(logFile);
  let dirReady = false;

  async function ensureDir() {
    if (dirReady) return;
    await mkdir(dir, { recursive: true });
    dirReady = true;
  }

  return {
    logAttempt(entry) {
      const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n";
      ensureDir()
        .then(() => appendFile(logFile, line))
        .catch(() => {});
    }
  };
}
