import { binanceLike } from "./binance-like";

/**
 * Aster — public futures API (Binance-compatible), no API key.
 * Docs: https://asterdex.github.io/aster-api-website/futures/general-info/
 * ⚠️ Funding interval varies per symbol (fundingInfo), e.g. BTCUSDT observed at 2h.
 */
export const aster = binanceLike("aster", () => process.env.ASTER_API_BASE || "https://fapi.asterdex.com");
