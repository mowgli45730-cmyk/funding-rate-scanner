import { EXCHANGES } from "@/config/exchanges";
import { ASSETS } from "@/config/assets";
import { ExchangeError } from "./http";
import { buildRows } from "./normalize";
import type { ExchangeAdapter, ExchangeId, ExchangeStatus, FundingRate, FundingSnapshot } from "./types";

/**
 * Aggregation layer: calls every adapter in parallel, isolates failures,
 * and returns one normalized snapshot.
 *
 * - Each exchange gets a hard deadline (EXCHANGE_DEADLINE_MS): a slow exchange becomes
 *   a "timeout" and never delays the others / the page.
 * - Short in-memory cache (per server instance) protects exchange rate limits.
 * - Stale-while-revalidate: once a snapshot exists, requests never wait for the exchanges;
 *   they get the last snapshot (with its real timestamp) while a refresh runs in the background.
 */
const CACHE_TTL_MS = Math.max(1000, Number(process.env.CACHE_TTL_MS) || 10_000);
const DEADLINE_MS = Math.max(500, Number(process.env.EXCHANGE_DEADLINE_MS) || 4000);
/** Beyond this age a cached snapshot is too old to serve while revalidating: wait for fresh data. */
const MAX_STALE_MS = CACHE_TTL_MS * 3;

/**
 * Cache state lives on globalThis so the page (SSR) and the API route — bundled separately
 * by Next.js — share one cache per server process instead of each calling the exchanges.
 */
type CacheState = { cache: { at: number; snapshot: FundingSnapshot } | null; inflight: Promise<FundingSnapshot> | null };
const KEY = Symbol.for("funding-rate-scanner.cache");
const g = globalThis as unknown as Record<symbol, CacheState>;
const state: CacheState = (g[KEY] ??= { cache: null, inflight: null });

export async function collect(
  adapters: ExchangeAdapter[] = EXCHANGES.map((e) => e.adapter),
  assets = ASSETS,
  deadlineMs = DEADLINE_MS,
): Promise<FundingSnapshot> {
  const settled = await Promise.allSettled(
    adapters.map(async (a) => {
      const t0 = Date.now();
      const signal = AbortSignal.timeout(deadlineMs);
      try {
        const res = await Promise.race([
          a.fetchFunding(assets, signal),
          new Promise<never>((_, reject) =>
            signal.addEventListener("abort", () => reject(new ExchangeError(a.id, "timeout", `no answer within ${deadlineMs}ms`))),
          ),
        ]);
        return { id: a.id, ...res, latencyMs: Date.now() - t0 };
      } catch (err) {
        throw Object.assign(
          err instanceof ExchangeError ? err : new ExchangeError(a.id, "bad_response", (err as Error)?.message ?? "unknown error"),
          { latencyMs: Date.now() - t0 },
        );
      }
    }),
  );

  const all: FundingRate[] = [];
  const statuses: ExchangeStatus[] = settled.map((s, i) => {
    const id = adapters[i].id;
    if (s.status === "fulfilled") {
      all.push(...s.value.rates);
      const found = new Set(s.value.rates.map((r) => r.asset));
      const unavailable = new Set(s.value.unavailable);
      return {
        exchange: id,
        ok: true,
        missingAssets: assets.map((a) => a.asset).filter((a) => !found.has(a) && !unavailable.has(a)),
        unavailableAssets: [...unavailable],
        latencyMs: s.value.latencyMs,
      };
    }
    const e = s.reason as ExchangeError & { latencyMs?: number };
    // Full message stays in server logs; the public API only exposes the error kind.
    console.warn(`[funding] ${id} failed: ${e.kind} — ${e.message}`);
    return {
      exchange: id,
      ok: false,
      error: { kind: e.kind ?? "bad_response" },
      missingAssets: [],
      unavailableAssets: [],
      latencyMs: e.latencyMs ?? 0,
    };
  });

  const order: ExchangeId[] = adapters.map((a) => a.id);
  return {
    fetchedAt: Date.now(),
    basis: "8h",
    exchanges: statuses,
    rows: buildRows(assets.map((a) => a.asset), all, order),
  };
}

function revalidate(): Promise<FundingSnapshot> {
  if (!state.inflight) {
    state.inflight = collect()
      .then((snapshot) => {
        state.cache = { at: Date.now(), snapshot };
        return snapshot;
      })
      .finally(() => {
        state.inflight = null;
      });
  }
  return state.inflight;
}

export async function getSnapshot(): Promise<FundingSnapshot> {
  const age = state.cache ? Date.now() - state.cache.at : Infinity;
  if (state.cache && age < CACHE_TTL_MS) return state.cache.snapshot;
  if (state.cache && age < MAX_STALE_MS) {
    revalidate().catch(() => {}); // background refresh, serve the last snapshot now
    return state.cache.snapshot;
  }
  return revalidate();
}

/** Test helper. */
export function __resetCache() {
  state.cache = null;
  state.inflight = null;
}
