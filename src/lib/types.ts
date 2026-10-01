/**
 * Shared, exchange-agnostic data model.
 *
 * Every adapter converts its raw API payload into `FundingRate` objects.
 * The frontend only ever sees this normalized shape.
 */

/** Perp DEX venues shown in the MVP. */
export type DexId = "hyperliquid" | "lighter" | "variational" | "aster" | "edgex" | "grvt" | "tradexyz" | "arcus";
/** A page / asset universe of the scanner. */
export type Market = "crypto" | "tradfi";
/** CEX venues kept as a secondary / reference category (V2, not shown in the MVP). */
export type CexId = "binance" | "bybit" | "okx";
/** Any venue the app knows how to read. */
export type ExchangeId = DexId | CexId;

/** One normalized funding observation for one asset on one exchange. */
export interface FundingRate {
  exchange: ExchangeId;
  /** Asset ticker used across the app (e.g. "BTC"). */
  asset: string;
  /** Exchange-native instrument symbol (e.g. "BTCUSDT", "BTC-USDT-SWAP", "BTC"). */
  symbol: string;
  /** The value exactly as the API returned it (string), for transparency. */
  apiValue: string;
  /**
   * Decimal rate over `rateBasisHours` (0.0001 = 0.01 %). Equal to the API value, except when the
   * API reports in percent (GRVT: value / 100).
   */
  fundingRate: number;
  /** Same value expressed in percent (fundingRate × 100), over `rateBasisHours`. */
  fundingRatePercent: number;
  /**
   * Period the API value refers to, in hours. Usually = the settlement interval, but some venues
   * report a normalized rate: Lighter's /funding-rates is on an 8h basis, Variational is annualized (8760h).
   */
  rateBasisHours: number;
  /** How often funding is actually settled for this instrument, in hours. */
  fundingIntervalHours: number;
  /** True when the interval could not be read from the API and the documented default was used. */
  intervalAssumed: boolean;
  /**
   * Rate rescaled to an 8-hour window, in percent — the value used for comparison.
   * Needed because venues settle every 1h, 2h, 4h or 8h and some report annualized values.
   * This is a simple linear rescale (percent × 8 / rateBasisHours), NOT an APR/APY.
   */
  fundingRate8hPercent: number;
  /** Next funding settlement time (ms since epoch) or null when not available. */
  nextFundingTime: number | null;
  /** Timestamp of the data point (ms). Exchange-provided when available, otherwise fetch time. */
  timestamp: number;
  /** Set when the venue lists a proxy instead of the exact asset (e.g. "ETF · SPY" for US500). */
  proxy?: string;
}

export type ExchangeErrorKind =
  | "timeout"
  | "rate_limited"
  | "http_error"
  | "network"
  | "bad_response";

export interface ExchangeStatus {
  exchange: ExchangeId;
  ok: boolean;
  error?: { kind: ExchangeErrorKind };
  /** Assets not listed on this exchange (or listed without funding data). */
  missingAssets: string[];
  /** Assets whose request failed while the exchange was otherwise up (partial outage). */
  unavailableAssets: string[];
  latencyMs: number;
}

/** Row shown in the table: one asset, one cell per exchange. */
export interface AssetRow {
  asset: string;
  /** Display name (e.g. "Gold"), when different from the ticker. */
  label?: string;
  rates: Partial<Record<ExchangeId, FundingRate>>;
  /** Exchange(s) with the highest 8h rate (several if tied). Empty when no data. */
  highest: ExchangeId[];
  /** Exchange(s) with the lowest 8h rate (several if tied). Empty when no data. */
  lowest: ExchangeId[];
  /** True when ≥2 exchanges have data and all show exactly the same rate. */
  tie: boolean;
}

/** Full payload returned by GET /api/v1/funding. */
export interface FundingSnapshot {
  /** When the aggregation finished (ms). */
  fetchedAt: number;
  basis: "8h";
  market: Market;
  exchanges: ExchangeStatus[];
  rows: AssetRow[];
}

/** Contract every exchange adapter implements. */
export interface ExchangeAdapter {
  id: ExchangeId;
  /**
   * Fetch funding data for the given assets.
   * Must throw an `ExchangeError` on failure; must NOT invent values.
   * Assets not listed on the exchange are simply absent from the result.
   */
  fetchFunding(assets: AssetConfig[], signal?: AbortSignal): Promise<AdapterResult>;
}

export interface AdapterResult {
  rates: FundingRate[];
  /** Assets whose individual request failed (partial outage) — shown as "unavailable", not "not listed". */
  unavailable: string[];
}

export interface AssetConfig {
  /** Display ticker, e.g. "BTC". */
  asset: string;
  /** Display name (e.g. "Gold"). */
  label?: string;
  /** Optional per-exchange symbol overrides when the default convention doesn't apply. */
  symbols?: Partial<Record<ExchangeId, string>>;
  /** Venues that list a proxy rather than the exact asset (e.g. an ETF for an index), with a short label. */
  proxy?: Partial<Record<ExchangeId, string>>;
}
