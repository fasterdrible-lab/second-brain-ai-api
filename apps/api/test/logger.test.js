import assert from "node:assert/strict";
import { readFile, rm, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createLogger } from "../src/logger.js";

async function withTempLog(fn) {
  const dir = await mkdtemp(join(tmpdir(), "logger-test-"));
  const logFile = join(dir, "attempts.ndjson");
  try {
    await fn(logFile);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("logAttempt writes a valid NDJSON line", async () => {
  await withTempLog(async (logFile) => {
    const logger = createLogger({ logFile });

    logger.logAttempt({
      requestId: "req-1",
      provider: "anthropic",
      status: "success",
      latencyMs: 500,
      inputTokens: 10,
      outputTokens: 20
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const content = await readFile(logFile, "utf8");
    const lines = content.trim().split("\n");
    assert.equal(lines.length, 1);

    const entry = JSON.parse(lines[0]);
    assert.equal(typeof entry.ts, "string");
    assert.equal(entry.requestId, "req-1");
    assert.equal(entry.provider, "anthropic");
    assert.equal(entry.status, "success");
    assert.equal(entry.latencyMs, 500);
    assert.equal(entry.inputTokens, 10);
    assert.equal(entry.outputTokens, 20);
  });
});

test("logAttempt appends multiple entries", async () => {
  await withTempLog(async (logFile) => {
    const logger = createLogger({ logFile });

    logger.logAttempt({ requestId: "req-1", provider: "openai", status: "failed" });
    logger.logAttempt({ requestId: "req-1", provider: "anthropic", status: "success" });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const content = await readFile(logFile, "utf8");
    const lines = content.trim().split("\n");
    assert.equal(lines.length, 2);

    assert.equal(JSON.parse(lines[0]).provider, "openai");
    assert.equal(JSON.parse(lines[1]).provider, "anthropic");
  });
});

test("logAttempt creates log directory if it does not exist", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logger-test-"));
  const logFile = join(dir, "nested", "dir", "attempts.ndjson");

  try {
    const logger = createLogger({ logFile });
    logger.logAttempt({ requestId: "req-1", provider: "gemini", status: "skipped" });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const content = await readFile(logFile, "utf8");
    const entry = JSON.parse(content.trim());
    assert.equal(entry.provider, "gemini");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
