import { describe, expect, it } from "vitest";
import { buildRows, formatPercent, makeFundingRate, parseNum, to8hPercent, toPercent } from "@/lib/normalize";

describe("unit conversion", () => {
  it("decimal → percent: 0.0001 = 0.0100%", () => {
    expect(toPercent(0.0001)).toBe(0.01);
    expect(formatPercent(toPercent(0.0001))).toBe("+0.0100%");
  });
  it("handles negatives, zero and float noise", () => {
    expect(formatPercent(toPercent(-0.00002345))).toBe("-0.0023%");
    expect(formatPercent(toPercent(0))).toBe("0.0000%");
    expect(toPercent(0.00007)).toBe(0.007); // 0.00007*100 = 0.007000000000000001 in raw JS
  });
  it("rescales to 8h: hourly 0.00125% → 0.0100% per 8h; 4h 0.005% → 0.01%", () => {
    expect(to8hPercent(0.00125, 1)).toBe(0.01);
    expect(to8hPercent(0.005, 4)).toBe(0.01);
    expect(to8hPercent(0.01, 8)).toBe(0.01);
    expect(() => to8hPercent(0.01, 0)).toThrow();
  });
  it("never turns missing data into 0", () => {
    for (const v of ["", " ", null, undefined, "NaN", "abc", {}]) expect(parseNum(v)).toBeNull();
    expect(parseNum("0")).toBe(0);
    expect(parseNum("-0.0001")).toBe(-0.0001);
  });
  it("formatPercent returns N/A for missing values", () => {
    expect(formatPercent(null)).toBe("N/A");
    expect(formatPercent(undefined)).toBe("N/A");
    expect(formatPercent(Number.NaN)).toBe("N/A");
  });
});

describe("buildRows", () => {
  const mk = (exchange: "binance" | "bybit" | "okx" | "hyperliquid", raw: number, h = 8) =>
    makeFundingRate({ exchange, asset: "BTC", symbol: "X", rawRate: raw, intervalHours: h, nextFundingTime: null, timestamp: 1 });

  it("picks highest / lowest on the 8h basis (hourly HL is scaled ×8)", () => {
    const rows = buildRows(["BTC"], [mk("binance", 0.0001), mk("bybit", 0.00007), mk("okx", -0.00002), mk("hyperliquid", 0.00001875, 1)], [
      "binance", "bybit", "okx", "hyperliquid",
    ]);
    expect(rows[0].rates.hyperliquid!.fundingRate8hPercent).toBe(0.015);
    expect(rows[0].highest).toEqual(["hyperliquid"]);
    expect(rows[0].lowest).toEqual(["okx"]);
    expect(rows[0].tie).toBe(false);
  });
  it("full tie → tie=true, all exchanges listed (never favours one)", () => {
    const eq = buildRows(["BTC"], [mk("binance", 0.0001), mk("bybit", 0.0001)], ["binance", "bybit"])[0];
    expect(eq.tie).toBe(true);
    expect(eq.highest).toEqual(["binance", "bybit"]);
  });
  it("partial tie → every tied exchange is reported", () => {
    const r = buildRows(["BTC"], [mk("binance", 0.0001), mk("bybit", 0.0001), mk("okx", -0.0001)], ["binance", "bybit", "okx"])[0];
    expect(r.highest).toEqual(["binance", "bybit"]);
    expect(r.lowest).toEqual(["okx"]);
    expect(r.tie).toBe(false);
  });
  it("single exchange → it is both highest and lowest, not a tie", () => {
    const r = buildRows(["BTC"], [mk("okx", -0.0003)], ["okx"])[0];
    expect(r).toMatchObject({ highest: ["okx"], lowest: ["okx"], tie: false });
  });
  it("keeps assets with no data as empty rows (rendered N/A)", () => {
    const rows = buildRows(["BTC", "ZZZ"], [mk("binance", 0.0001)], ["binance"]);
    expect(rows[1]).toEqual({ asset: "ZZZ", rates: {}, highest: [], lowest: [], tie: false });
  });
});
