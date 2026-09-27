import "server-only";
import type { ExchangeAdapter, ExchangeId } from "@/lib/types";
import { AFFILIATE_LINKS } from "./affiliates";
import { hyperliquid } from "@/lib/adapters/hyperliquid";
import { lighter } from "@/lib/adapters/lighter";
import { variational } from "@/lib/adapters/variational";
import { aster } from "@/lib/adapters/aster";
import { edgex } from "@/lib/adapters/edgex";
import { grvt } from "@/lib/adapters/grvt";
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
  /** Shown in the MVP table. */
  enabled: boolean;
  /** Short monogram used as a lightweight logo (no third-party logo files shipped). */
  logo: { text: string; bg: string; fg: string };
  /** Official, non-affiliate URL used when no affiliate link is configured. */
  officialUrl: string;
  /** Domains an affiliate link may point to (subdomains allowed). Protects against typos. */
  affiliateDomains: string[];
  adapter: ExchangeAdapter;
}

export const VENUES: ExchangeDefinition[] = [
  { id: "hyperliquid", name: "Hyperliquid", category: "dex", enabled: true, logo: { text: "HL", bg: "#97FCE4", fg: "#0B1F1A" }, officialUrl: "https://app.hyperliquid.xyz/trade", affiliateDomains: ["hyperliquid.xyz"], adapter: hyperliquid },
  { id: "aster", name: "Aster", category: "dex", enabled: true, logo: { text: "As", bg: "#E9C46A", fg: "#1A1406" }, officialUrl: "https://www.asterdex.com", affiliateDomains: ["asterdex.com"], adapter: aster },
  { id: "lighter", name: "Lighter", category: "dex", enabled: true, logo: { text: "Li", bg: "#F2F2F2", fg: "#111" }, officialUrl: "https://app.lighter.xyz", affiliateDomains: ["lighter.xyz"], adapter: lighter },
  { id: "variational", name: "Variational", category: "dex", enabled: true, logo: { text: "Va", bg: "#7C5CFF", fg: "#fff" }, officialUrl: "https://omni.variational.io", affiliateDomains: ["variational.io"], adapter: variational },
  { id: "edgex", name: "edgeX", category: "dex", enabled: true, logo: { text: "eX", bg: "#1FD18B", fg: "#08140E" }, officialUrl: "https://pro.edgex.exchange", affiliateDomains: ["edgex.exchange"], adapter: edgex },
  { id: "grvt", name: "GRVT", category: "dex", enabled: true, logo: { text: "Gr", bg: "#3B82F6", fg: "#fff" }, officialUrl: "https://grvt.io", affiliateDomains: ["grvt.io"], adapter: grvt },
  // ── CEX reference category (V2) ──
  { id: "binance", name: "Binance", category: "cex", enabled: false, logo: { text: "B", bg: "#F0B90B", fg: "#111" }, officialUrl: "https://www.binance.com/en/futures", affiliateDomains: ["binance.com"], adapter: binance },
  { id: "bybit", name: "Bybit", category: "cex", enabled: false, logo: { text: "By", bg: "#F7A600", fg: "#111" }, officialUrl: "https://www.bybit.com/trade/usdt/BTCUSDT", affiliateDomains: ["bybit.com"], adapter: bybit },
  { id: "okx", name: "OKX", category: "cex", enabled: false, logo: { text: "OK", bg: "#E6E6E6", fg: "#111" }, officialUrl: "https://www.okx.com/trade-swap", affiliateDomains: ["okx.com"], adapter: okx },
];

/** Venues shown in the MVP table (enabled DEX), in display order. */
export const EXCHANGES = VENUES.filter((v) => v.enabled);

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
}

export function publicExchanges(): PublicExchange[] {
  return EXCHANGES.map((e) => {
    const aff = affiliateFor(e);
    return { id: e.id, name: e.name, logo: e.logo, tradeUrl: aff ?? e.officialUrl, isAffiliate: aff !== null };
  });
}

/** Enabled venues whose affiliate link is missing or invalid. */
export function missingAffiliateLinks(): string[] {
  return EXCHANGES.filter((e) => !affiliateFor(e)).map((e) => e.name);
}
