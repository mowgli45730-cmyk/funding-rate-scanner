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
export const ASSETS: AssetConfig[] = [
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
