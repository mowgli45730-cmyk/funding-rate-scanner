import type { ExchangeErrorKind, ExchangeId } from "./types";

export class ExchangeError extends Error {
  constructor(
    public exchange: ExchangeId,
    public kind: ExchangeErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ExchangeError";
  }
}

export const DEFAULT_TIMEOUT_MS = Number(process.env.EXCHANGE_TIMEOUT_MS) || 3000;

/**
 * fetch + JSON with a hard timeout and typed errors.
 * One exchange failing must never throw anything other than ExchangeError.
 */
export async function fetchJson<T = unknown>(
  exchange: ExchangeId,
  url: string,
  init: RequestInit & { timeoutMs?: number; parse4xxBody?: boolean } = {},
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal, parse4xxBody = false, ...rest } = init;
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      signal: combined,
      cache: "no-store",
      headers: { Accept: "application/json", ...(rest.headers ?? {}) },
    });
  } catch (err) {
    if (timeout.aborted) throw new ExchangeError(exchange, "timeout", `timed out after ${timeoutMs}ms`);
    throw new ExchangeError(exchange, "network", (err as Error)?.message || "network error");
  }

  if (res.status === 429 || res.status === 418) {
    throw new ExchangeError(exchange, "rate_limited", `HTTP ${res.status} (rate limited)`);
  }
  // Some APIs (OKX) return business error codes in a 4xx JSON body; let the adapter read them.
  const readable4xx = parse4xxBody && res.status >= 400 && res.status < 500;
  if (!res.ok && !readable4xx) {
    throw new ExchangeError(exchange, "http_error", `HTTP ${res.status}`);
  }
  try {
    return (await res.json()) as T;
  } catch {
    if (!res.ok) throw new ExchangeError(exchange, "http_error", `HTTP ${res.status}`);
    throw new ExchangeError(exchange, "bad_response", "invalid JSON");
  }
}

/** Run async tasks with a concurrency cap (used for per-symbol endpoints like OKX). */
export async function mapLimit<I, O>(items: I[], limit: number, fn: (item: I) => Promise<O>): Promise<O[]> {
  const out: O[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}
