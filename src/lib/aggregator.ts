import { after } from "next/server";
import { venuesFor } from "@/config/exchanges";
import { ASSETS_BY_MARKET } from "@/config/assets";
import { ExchangeError } from "./http";
import { buildRows } from "./normalize";
import type { AssetConfig, ExchangeAdapter, ExchangeId, ExchangeStatus, FundingRate, FundingSnapshot, Market } from "./types";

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

export async function collect(
  adapters: ExchangeAdapter[] = venuesFor("crypto").map((e) => e.adapter),
  assets: AssetConfig[] = ASSETS_BY_MARKET.crypto,
  deadlineMs = DEADLINE_MS,
  market: Market = "crypto",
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
      // Tag venues that list a proxy (e.g. an ETF instead of the index) so the UI can badge it.
      for (const r of s.value.rates) {
        const proxy = assets.find((a) => a.asset === r.asset)?.proxy?.[id];
        all.push(proxy ? { ...r, proxy } : r);
      }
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
    market,
    exchanges: statuses,
    rows: buildRows(assets.map((a) => a.asset), all, order).map((row) => {
      const label = assets.find((a) => a.asset === row.asset)?.label;
      return label ? { ...row, label } : row;
    }),
  };
}


/**
 * Cache state lives on globalThis so the page (SSR) and the API route — bundled separately
 * by Next.js — share one cache per server process, per market.
 */
type Entry = { cache: { at: number; snapshot: FundingSnapshot } | null; inflight: Promise<FundingSnapshot> | null };
type CacheState = Record<Market, Entry>;
const KEY = Symbol.for("funding-rate-scanner.cache.v2");
const g = globalThis as unknown as Record<symbol, CacheState>;
const state: CacheState = (g[KEY] ??= { crypto: { cache: null, inflight: null }, tradfi: { cache: null, inflight: null } });

/**
 * Serverless platforms (Vercel) freeze the function between requests. A refresh started in the
 * background can be frozen mid-flight; when it resumes much later every timer has expired and all
 * venues look "timed out". Such a run is detected by its wall-clock time and re-run instead of cached.
 */
const FROZEN_RUN_MS = DEADLINE_MS * 3;

async function collectFresh(market: Market): Promise<FundingSnapshot> {
  const run = () => collect(venuesFor(market).map((v) => v.adapter), ASSETS_BY_MARKET[market], DEADLINE_MS, market);
  const t0 = Date.now();
  const snapshot = await run();
  if (Date.now() - t0 > FROZEN_RUN_MS) return run(); // the process was suspended: results are not trustworthy
  return snapshot;
}

function revalidate(market: Market): Promise<FundingSnapshot> {
  const e = state[market];
  if (!e.inflight) {
    e.inflight = collectFresh(market)
      .then((snapshot) => {
        e.cache = { at: Date.now(), snapshot };
        return snapshot;
      })
      .finally(() => {
        e.inflight = null;
      });
  }
  return e.inflight;
}

/** Keep the function alive until background work ends (Next.js `after`); falls back outside a request. */
function runInBackground(work: Promise<unknown>) {
  const safe = work.catch(() => {});
  try {
    after(() => safe);
  } catch {
    /* not in a request scope (tests, scripts): plain fire-and-forget */
  }
}

export async function getSnapshot(market: Market = "crypto"): Promise<FundingSnapshot> {
  const e = state[market];
  const age = e.cache ? Date.now() - e.cache.at : Infinity;
  if (e.cache && age < CACHE_TTL_MS) return e.cache.snapshot;
  if (e.cache && age < MAX_STALE_MS) {
    runInBackground(revalidate(market)); // serve the last snapshot now, refresh in the background
    return e.cache.snapshot;
  }
  return revalidate(market);
}

/** Test helper. */
export function __resetCache() {
  for (const m of Object.keys(state) as Market[]) state[m] = { cache: null, inflight: null };
}
