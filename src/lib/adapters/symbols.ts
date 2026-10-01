import type { AssetConfig, ExchangeId } from "../types";

const DEFAULT_SYMBOL: Record<ExchangeId, (asset: string) => string> = {
  binance: (a) => `${a}USDT`,
  bybit: (a) => `${a}USDT`,
  okx: (a) => `${a}-USDT-SWAP`,
  hyperliquid: (a) => a,
  lighter: (a) => a,
  variational: (a) => a,
  aster: (a) => `${a}USDT`,
  edgex: (a) => `${a}USDC`,
  grvt: (a) => `${a}_USDT_Perp`,
  tradexyz: (a) => `xyz:${a}`,
  arcus: (a) => `${a}-USD`,
};

export function symbolFor(exchange: ExchangeId, cfg: AssetConfig): string {
  return cfg.symbols?.[exchange] ?? DEFAULT_SYMBOL[exchange](cfg.asset);
}
