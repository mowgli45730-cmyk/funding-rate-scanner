import { binanceLike } from "./binance-like";

/** Binance USDⓈ-M Futures (CEX reference category — V2, not shown in the MVP). */
export const binance = binanceLike("binance", () => process.env.BINANCE_API_BASE || "https://fapi.binance.com");
