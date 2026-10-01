import "server-only";
import type { ExchangeAdapter, ExchangeId, Market } from "@/lib/types";
import { AFFILIATE_LINKS } from "./affiliates";
import { hyperliquid, tradexyz } from "@/lib/adapters/hyperliquid";
import { lighter } from "@/lib/adapters/lighter";
import { variational } from "@/lib/adapters/variational";
import { aster } from "@/lib/adapters/aster";
import { edgex } from "@/lib/adapters/edgex";
import { grvt } from "@/lib/adapters/grvt";
import { arcus } from "@/lib/adapters/arcus";
import { binance } from "@/lib/adapters/binance";
import { bybit } from "@/lib/adapters/bybit";
import { okx } from "@/lib/adapters/okx";

/**
 * Single registry of venues.
 *
 * MVP = top perp DEX by volume / open interest (DefiLlama, 2026-09-27), in ranking order.
 * CEX venues stay in the registry as a secondary "reference" category, disabled for the MVP (V2).
 *
 * To add a venue:
 *   1. add its id to `DexId` / `CexId` (src/lib/types.ts)
 *   2. write src/lib/adapters/<id>.ts (+ default symbol rule in symbols.ts)
 *   3. add one entry below + its link in src/config/affiliates.ts
 * The table columns are generated from this list — no UI change needed.
 */
export type VenueCategory = "dex" | "cex";

export interface ExchangeDefinition {
  id: ExchangeId;
  name: string;
  category: VenueCategory;
  /** Shown on the site. */
  enabled: boolean;
  /** Pages (asset universes) this venue appears on. */
  markets: Market[];
  /** Short monogram used as a lightweight logo (no third-party logo files shipped). */
  logo: { text: string; bg: string; fg: string };
  /** Official, non-affiliate URL used when no affiliate link is configured. */
  officialUrl: string;
  /** Domains an affiliate link may point to (subdomains allowed). Protects against typos. */
  affiliateDomains: string[];
  /** Perp metrics used to justify the venue selection (static snapshot, not live data). */
  selection?: SelectionMetrics;
  adapter: ExchangeAdapter;
}

/** Snapshot of perp metrics (USD) used to select the venues. Update when re-ranking. */
export interface SelectionMetrics {
  volume24h: number;
  /** DefiLlama "normalized" 24h volume when published (null = not published). */
  normalizedVolume24h: number | null;
  /** null = not published by the source. */
  volume7d: number | null;
  volume30d: number;
  openInterest: number;
  source: string;
  asOf: string;
}

const LLAMA = "DefiLlama /perps";
const AS_OF = "2026-09-27";
const m = (v24: number, n24: number | null, v7: number | null, v30: number, oi: number): SelectionMetrics => ({
  volume24h: v24 * 1e6,
  normalizedVolume24h: n24 === null ? null : n24 * 1e6,
  volume7d: v7 === null ? null : v7 * 1e6,
  volume30d: v30 * 1e6,
  openInterest: oi * 1e6,
  source: LLAMA,
  asOf: AS_OF,
});

export const VENUES: ExchangeDefinition[] = [
  { id: "hyperliquid", name: "Hyperliquid", category: "dex", enabled: true, markets: ["crypto"], logo: { text: "HL", bg: "#97FCE4", fg: "#0B1F1A" }, officialUrl: "https://app.hyperliquid.xyz/trade", affiliateDomains: ["hyperliquid.xyz"], selection: m(2951, 2951, 56033, 209123, 8457), adapter: hyperliquid },
  { id: "aster", name: "Aster", category: "dex", enabled: true, markets: ["crypto"], logo: { text: "As", bg: "#E9C46A", fg: "#1A1406" }, officialUrl: "https://www.asterdex.com", affiliateDomains: ["asterdex.com"], selection: m(855, 689, 13162, 66723, 1433), adapter: aster },
  { id: "lighter", name: "Lighter", category: "dex", enabled: true, markets: ["crypto", "tradfi"], logo: { text: "Li", bg: "#F2F2F2", fg: "#111" }, officialUrl: "https://app.lighter.xyz", affiliateDomains: ["lighter.xyz"], selection: m(995, 652, 14424, 53105, 860), adapter: lighter },
  { id: "variational", name: "Variational", category: "dex", enabled: true, markets: ["crypto", "tradfi"], logo: { text: "Va", bg: "#7C5CFF", fg: "#fff" }, officialUrl: "https://omni.variational.io", affiliateDomains: ["variational.io"], selection: m(879, null, 19467, 50696, 1057), adapter: variational },
  { id: "edgex", name: "edgeX", category: "dex", enabled: true, markets: ["crypto", "tradfi"], logo: { text: "eX", bg: "#1FD18B", fg: "#08140E" }, officialUrl: "https://pro.edgex.exchange", affiliateDomains: ["edgex.exchange"], selection: m(343, 288, 9405, 38574, 253), adapter: edgex },
  { id: "grvt", name: "GRVT", category: "dex", enabled: true, markets: ["crypto", "tradfi"], logo: { text: "Gr", bg: "#3B82F6", fg: "#fff" }, officialUrl: "https://grvt.io", affiliateDomains: ["grvt.io"], selection: m(548, 521, 3738, 14515, 476), adapter: grvt },
  // TradeXYZ: HIP-3 dex on Hyperliquid, TradFi only (no crypto). DefiLlama tradeXYZ page 2026-09-27: 30d $50.53B, OI $3.85B;
  // 24h from Hyperliquid's API that Sunday ($291M, equity markets closed); 7d not published → null.
  { id: "tradexyz", name: "TradeXYZ", category: "dex", enabled: true, markets: ["tradfi"], logo: { text: "XYZ", bg: "#FF6B3D", fg: "#fff" }, officialUrl: "https://trade.xyz", affiliateDomains: ["trade.xyz"], selection: { ...m(291, null, null, 50528, 3846), source: "DefiLlama (30d, OI) + Hyperliquid API (24h)" }, adapter: tradexyz },
  // Arcus (dYdX team × Robinhood Crypto, Robinhood Chain), added 2026-10-01. DefiLlama "Arcus Perps" 2026-10-01:
  // 24h $423.66M, 7d $1.889B, 30d $3.691B, OI $36.05M. Crypto: BTC/ETH/SOL/XRP/DOGE only; TradFi via ETFs (GLD, SLV, USO, SPY, QQQ).
  { id: "arcus", name: "Arcus", category: "dex", enabled: true, markets: ["crypto", "tradfi"], logo: { text: "Ar", bg: "#1F4D2E", fg: "#fff" }, officialUrl: "https://arcus.xyz", affiliateDomains: ["arcus.xyz"], selection: { ...m(424, null, 1889, 3691, 36), asOf: "2026-10-01" }, adapter: arcus },
  // ── CEX reference category (V2) ──
  { id: "binance", name: "Binance", category: "cex", enabled: false, markets: ["crypto"], logo: { text: "B", bg: "#F0B90B", fg: "#111" }, officialUrl: "https://www.binance.com/en/futures", affiliateDomains: ["binance.com"], adapter: binance },
  { id: "bybit", name: "Bybit", category: "cex", enabled: false, markets: ["crypto"], logo: { text: "By", bg: "#F7A600", fg: "#111" }, officialUrl: "https://www.bybit.com/trade/usdt/BTCUSDT", affiliateDomains: ["bybit.com"], adapter: bybit },
  { id: "okx", name: "OKX", category: "cex", enabled: false, markets: ["crypto"], logo: { text: "OK", bg: "#E6E6E6", fg: "#111" }, officialUrl: "https://www.okx.com/trade-swap", affiliateDomains: ["okx.com"], adapter: okx },
];

/** Crypto page venues (enabled), in display order. Kept for backward compatibility. */
export const EXCHANGES = VENUES.filter((v) => v.enabled && v.markets.includes("crypto"));

/** Enabled venues for a page, in display order. TradFi order: TradeXYZ first (largest OI), then the rest. */
export function venuesFor(market: Market): ExchangeDefinition[] {
  const list = VENUES.filter((v) => v.enabled && v.markets.includes(market));
  return market === "tradfi" ? [...list.filter((v) => v.id === "tradexyz"), ...list.filter((v) => v.id !== "tradexyz")] : list;
}

/**
 * Validates an affiliate URL: https only, and on the venue's own domain.
 * Anything else is ignored (the official site is used) and a warning is logged.
 */
export function safeAffiliateUrl(value: string | undefined, domains: string[]): string | null {
  if (!value || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    const host = u.hostname.toLowerCase();
    const domainOk = domains.some((d) => host === d || host.endsWith(`.${d}`));
    if (u.protocol === "https:" && domainOk) return u.toString();
  } catch {
    /* fall through */
  }
  console.warn(`[config] ignored invalid affiliate URL: ${value}`);
  return null;
}

/** Env override (<ID>_AFFILIATE_URL) wins over the value in affiliates.ts. */
export function affiliateFor(v: ExchangeDefinition): string | null {
  const envValue = process.env[`${v.id.toUpperCase()}_AFFILIATE_URL`];
  return safeAffiliateUrl(envValue !== undefined ? envValue : AFFILIATE_LINKS[v.id], v.affiliateDomains);
}

/** Public, client-safe view of a venue (what the UI receives). */
export interface PublicExchange {
  id: ExchangeId;
  name: string;
  logo: ExchangeDefinition["logo"];
  tradeUrl: string;
  isAffiliate: boolean;
  /** Reported perp volume 24h (USD) from the selection snapshot, shown discreetly in the header. */
  volume24h: number | null;
  /** Tooltip describing the selection metrics. */
  selectionNote: string | null;
}

const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : `$${Math.round(v / 1e6)}M`);

export function publicExchanges(market: Market = "crypto"): PublicExchange[] {
  return venuesFor(market).map((e) => {
    const aff = affiliateFor(e);
    const s = e.selection;
    const note = s
      ? `Perp volume 24h ${usd(s.volume24h)}${s.normalizedVolume24h !== null ? ` (normalized ${usd(s.normalizedVolume24h)})` : ""} · 7d ${s.volume7d === null ? "n/a" : usd(s.volume7d)} · 30d ${usd(s.volume30d)} · Open interest ${usd(s.openInterest)} — ${s.source}, ${s.asOf}`
      : null;
    return { id: e.id, name: e.name, logo: e.logo, tradeUrl: aff ?? e.officialUrl, isAffiliate: aff !== null, volume24h: s?.volume24h ?? null, selectionNote: note };
  });
}

/** Enabled venues (all pages) whose affiliate link is missing or invalid. */
export function missingAffiliateLinks(): string[] {
  return VENUES.filter((e) => e.enabled && !affiliateFor(e)).map((e) => e.name);
}
