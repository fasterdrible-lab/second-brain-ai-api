export function createProviderCircuitBreaker({
  providerNames,
  failureThreshold = 2,
  cooldownMs = 60000,
  slowMs = 10000,
  now = () => Date.now()
}) {
  const states = new Map(
    providerNames.map((name) => [
      name,
      {
        provider: name,
        failureCount: 0,
        requests: 0,
        successes: 0,
        failures: 0,
        slowResponses: 0,
        lastLatencyMs: null,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastFailureReason: null,
        openedUntil: null
      }
    ])
  );

  function ensure(providerName) {
    if (!states.has(providerName)) {
      states.set(providerName, {
        provider: providerName,
        failureCount: 0,
        requests: 0,
        successes: 0,
        failures: 0,
        slowResponses: 0,
        lastLatencyMs: null,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastFailureReason: null,
        openedUntil: null
      });
    }

    return states.get(providerName);
  }

  function isOpen(providerName) {
    const state = ensure(providerName);
    return Boolean(state.openedUntil && state.openedUntil > now());
  }

  function getSkip(providerName) {
    const state = ensure(providerName);

    if (!isOpen(providerName)) {
      return null;
    }

    return {
      provider: providerName,
      status: "skipped",
      reason: "circuit_open",
      nextRetryAt: new Date(state.openedUntil).toISOString()
    };
  }

  function recordSuccess(providerName, latencyMs) {
    const state = ensure(providerName);
    const currentTime = now();
    const slow = latencyMs > slowMs;

    state.requests += 1;
    state.successes += 1;
    state.lastLatencyMs = latencyMs;
    state.lastSuccessAt = new Date(currentTime).toISOString();
    state.lastFailureReason = null;

    if (slow) {
      state.slowResponses += 1;
      state.failureCount = failureThreshold;
      state.openedUntil = currentTime + cooldownMs;
      return { slow, openedUntil: state.openedUntil };
    }

    state.failureCount = 0;
    state.openedUntil = null;
    return { slow, openedUntil: null };
  }

  function recordFailure(providerName, { latencyMs, reason, retryable }) {
    const state = ensure(providerName);
    const currentTime = now();

    state.requests += 1;
    state.failures += 1;
    state.lastLatencyMs = latencyMs;
    state.lastFailureAt = new Date(currentTime).toISOString();
    state.lastFailureReason = reason;

    if (retryable) {
      state.failureCount += 1;
    }

    if (retryable && state.failureCount >= failureThreshold) {
      state.openedUntil = currentTime + cooldownMs;
    }

    return {
      opened: Boolean(state.openedUntil && state.openedUntil > currentTime),
      openedUntil: state.openedUntil
    };
  }

  function getStatus() {
    return Object.fromEntries(
      Array.from(states.entries()).map(([providerName, state]) => {
        const open = isOpen(providerName);

        return [
          providerName,
          {
            state: open ? "cooldown" : "available",
            failureCount: state.failureCount,
            requests: state.requests,
            successes: state.successes,
            failures: state.failures,
            slowResponses: state.slowResponses,
            lastLatencyMs: state.lastLatencyMs,
            lastSuccessAt: state.lastSuccessAt,
            lastFailureAt: state.lastFailureAt,
            lastFailureReason: state.lastFailureReason,
            nextRetryAt: open ? new Date(state.openedUntil).toISOString() : null
          }
        ];
      })
    );
  }

  return {
    getSkip,
    recordSuccess,
    recordFailure,
    getStatus
  };
}
