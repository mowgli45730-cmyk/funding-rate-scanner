import type { AssetConfig } from "@/lib/types";

/**
 * Assets shown in the scanner, in display order.
 *
 * To add an asset: append `{ asset: "TICKER" }`.
 * Default symbol conventions are defined per exchange in src/config/exchanges.ts
 * (e.g. BTC → BTCUSDT on Binance, BTC-USDT-SWAP on OKX, BTC on Hyperliquid).
 * If an exchange uses a different symbol, add an override, e.g.
 *   { asset: "PEPE", symbols: { binance: "1000PEPEUSDT", hyperliquid: "kPEPE" } }
 * ⚠️ Overrides like 1000PEPE change the contract size, not the funding rate,
 *    but double-check before adding them.
 */
export const CRYPTO_ASSETS: AssetConfig[] = [
  { asset: "BTC" },
  { asset: "ETH" },
  { asset: "SOL" },
  { asset: "XRP" },
  { asset: "DOGE" },
  { asset: "BNB" },
  { asset: "ADA" },
  { asset: "AVAX" },
  { asset: "LINK" },
  { asset: "SUI" },
];

/** Backward-compatible alias (crypto page). */
export const ASSETS = CRYPTO_ASSETS;

/**
 * TradFi page (V2). Symbols verified by real API calls on 2026-09-27 (see projects/.../tradfi-research.md).
 * Venues without the exact index list an ETF (SPY for the S&P 500, QQQ for the Nasdaq-100): shown with an "ETF" badge.
 * TradeXYZ's XYZ100 is its own "XYZ U.S. 100" index (100 largest non-financial US companies).
 */
export const TRADFI_ASSETS: AssetConfig[] = [
  { asset: "GOLD", label: "Gold", symbols: { tradexyz: "xyz:GOLD", lighter: "XAU", variational: "XAU", edgex: "XAUUSDC", grvt: "XAU_USDT_Perp", arcus: "GLD-USD" }, proxy: { arcus: "ETF · GLD" } },
  { asset: "SILVER", label: "Silver", symbols: { tradexyz: "xyz:SILVER", lighter: "XAG", variational: "XAG", edgex: "XAGUSDC", grvt: "XAG_USDT_Perp", arcus: "SLV-USD" }, proxy: { arcus: "ETF · SLV" } },
  { asset: "WTI", label: "Oil (WTI)", symbols: { tradexyz: "xyz:CL", lighter: "WTI", variational: "CL", edgex: "CLUSDC", grvt: "CL_USDT_Perp", arcus: "USO-USD" }, proxy: { arcus: "ETF · USO" } },
  {
    asset: "US100",
    label: "US 100",
    symbols: { tradexyz: "xyz:XYZ100", lighter: "US100", variational: "QQQ", edgex: "QQQUSDC", grvt: "QQQ_USDT_Perp", arcus: "QQQ-USD" },
    proxy: { tradexyz: "XYZ100 index", variational: "ETF · QQQ", edgex: "ETF · QQQ", grvt: "ETF · QQQ", arcus: "ETF · QQQ" },
  },
  {
    asset: "US500",
    label: "US 500",
    symbols: { tradexyz: "xyz:SP500", lighter: "US500", variational: "US500", edgex: "SPYUSDC", grvt: "SPY_USDT_Perp", arcus: "SPY-USD" },
    proxy: { variational: "ETF · SPY", edgex: "ETF · SPY", grvt: "ETF · SPY", arcus: "ETF · SPY" },
  },
];

export const ASSETS_BY_MARKET = { crypto: CRYPTO_ASSETS, tradfi: TRADFI_ASSETS } as const;
