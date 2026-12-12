// lib/retry.js
// Timeout + single-retry scheduler for external AI calls. Dependency-free.
//
// Contract (design "Interfaces" + Property 6, Requirement 8.2):
//   retry.runWithRetry(fn, { timeoutMs = 20000, retries = 1 })
// Races each fn() attempt against a timeout clock and retries at most
// `retries` times (exactly one retry by default), so a call never exceeds
// two total attempts. Resolves with the first successful attempt's value;
// rejects with the last failure otherwise.

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_RETRIES = 1;

function attemptOnce(fn, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Operation timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const settle = (ok, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(value);
      else reject(value instanceof Error ? value : new Error(String(value)));
    };
    try {
      Promise.resolve(fn()).then(
        (value) => settle(true, value),
        (err) => settle(false, err),
      );
    } catch (err) {
      settle(false, err);
    }
  });
}

async function runWithRetry(fn, options = {}) {
  const timeoutMs =
    Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
      ? Number(options.timeoutMs)
      : DEFAULT_TIMEOUT_MS;
  // Policy bound (Property 6): at most one retry, i.e. two total attempts,
  // regardless of what a caller passes. `retries: 0` disables the retry;
  // any other value (including the default) enables exactly one.
  const disabled =
    options.retries === 0 || options.retries === '0' || options.retries === false;
  const retries = disabled ? 0 : DEFAULT_RETRIES;

  const maxAttempts = 1 + retries; // default: exactly one retry, two attempts total
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await attemptOnce(fn, timeoutMs);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export const retry = { runWithRetry, DEFAULT_TIMEOUT_MS, DEFAULT_RETRIES };
export default retry;

export { runWithRetry };
