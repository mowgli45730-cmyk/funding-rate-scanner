import type { AssetRow, ExchangeId, FundingRate } from "./types";

/**
 * Parse a numeric value from an API payload.
 * Returns null for anything that is not a finite number (empty string, null, "NaN"…),
 * so missing data becomes N/A instead of a fake 0.
 */
export function parseNum(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Decimal rate → percent. 0.0001 → 0.01 (i.e. 0.0100 %). Rounded to kill float noise. */
export function toPercent(decimalRate: number): number {
  return roundTo(decimalRate * 100, 10);
}

/** Rescale a percent expressed over `basisHours` to an 8-hour window. */
export function to8hPercent(percent: number, basisHours: number): number {
  if (!(basisHours > 0)) throw new Error(`invalid rate basis: ${basisHours}`);
  return roundTo((percent * 8) / basisHours, 10);
}

function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

/** Build a normalized FundingRate from a decimal rate expressed over `rateBasisHours`. */
export function makeFundingRate(input: {
  exchange: ExchangeId;
  asset: string;
  symbol: string;
  /** Decimal rate (0.0001 = 0.01 %) over rateBasisHours. */
  rawRate: number;
  /** Exact API string/number, kept for display. Defaults to String(rawRate). */
  apiValue?: string | number;
  /** Settlement interval in hours. */
  intervalHours: number;
  /** Period the rate refers to (defaults to the settlement interval). */
  rateBasisHours?: number;
  intervalAssumed?: boolean;
  nextFundingTime: number | null;
  timestamp: number;
}): FundingRate {
  const pct = toPercent(input.rawRate);
  const basis = input.rateBasisHours ?? input.intervalHours;
  return {
    exchange: input.exchange,
    asset: input.asset,
    symbol: input.symbol,
    // JSON numbers can carry float noise (0.00009599999999999999): show them at 12 significant digits.
    apiValue: typeof input.apiValue === "string" ? input.apiValue : String(Number((input.apiValue ?? input.rawRate).toPrecision(12))),
    fundingRate: input.rawRate,
    fundingRatePercent: pct,
    rateBasisHours: basis,
    fundingIntervalHours: input.intervalHours,
    intervalAssumed: input.intervalAssumed ?? false,
    fundingRate8hPercent: to8hPercent(pct, basis),
    nextFundingTime: input.nextFundingTime,
    timestamp: input.timestamp,
  };
}

/** Group normalized rates into table rows and compute highest / lowest on the 8h basis. */
export function buildRows(
  assets: string[],
  rates: FundingRate[],
  exchangeOrder: ExchangeId[],
): AssetRow[] {
  return assets.map((asset) => {
    const row: AssetRow = { asset, rates: {}, highest: [], lowest: [], tie: false };
    for (const r of rates) if (r.asset === asset) row.rates[r.exchange] = r;

    const present = exchangeOrder.filter((ex) => row.rates[ex]);
    if (present.length === 0) return row;
    const values = present.map((ex) => row.rates[ex]!.fundingRate8hPercent);
    const max = Math.max(...values);
    const min = Math.min(...values);
    // Every exchange at the max / min is reported: ties never favour one exchange.
    row.highest = present.filter((ex) => row.rates[ex]!.fundingRate8hPercent === max);
    row.lowest = present.filter((ex) => row.rates[ex]!.fundingRate8hPercent === min);
    row.tie = present.length >= 2 && max === min;
    return row;
  });
}

/** Format a percent value for display: "+0.0100%", "-0.0023%", "0.0000%". */
export function formatPercent(pct: number | null | undefined, decimals = 4): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "N/A";
  const fixed = Math.abs(pct).toFixed(decimals);
  if (Number(fixed) === 0) return `${(0).toFixed(decimals)}%`;
  return `${pct > 0 ? "+" : "-"}${fixed}%`;
}
