import { describe, expect, it, vi } from "vitest";
import { collect } from "@/lib/aggregator";
import { ExchangeError } from "@/lib/http";
import { makeFundingRate } from "@/lib/normalize";
import type { ExchangeAdapter } from "@/lib/types";

const ok = (id: "binance" | "bybit", raw: number): ExchangeAdapter => ({
  id,
  fetchFunding: async () => ({ rates: [makeFundingRate({ exchange: id, asset: "BTC", symbol: "BTCUSDT", rawRate: raw, intervalHours: 8, nextFundingTime: null, timestamp: 1 })], unavailable: [] }),
});

describe("aggregator isolation", () => {
  it("one exchange failing does not affect the others", async () => {
    const down: ExchangeAdapter = { id: "okx", fetchFunding: async () => { throw new ExchangeError("okx", "timeout", "timed out"); } };
    const crash: ExchangeAdapter = { id: "hyperliquid", fetchFunding: async () => { throw new TypeError("boom"); } };
    const snap = await collect([ok("binance", 0.0001), ok("bybit", 0.0002), down, crash], [{ asset: "BTC" }, { asset: "ETH" }]);
    expect(snap.exchanges.find((e) => e.exchange === "okx")).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(snap.exchanges.find((e) => e.exchange === "hyperliquid")).toMatchObject({ ok: false, error: { kind: "bad_response" } });
    expect(snap.exchanges.find((e) => e.exchange === "binance")).toMatchObject({ ok: true, missingAssets: ["ETH"] });
    expect(JSON.stringify(snap.exchanges)).not.toContain("boom"); // raw error messages are not exposed
    const btc = snap.rows.find((r) => r.asset === "BTC")!;
    expect(Object.keys(btc.rates).sort()).toEqual(["binance", "bybit"]);
    expect(btc.highest).toEqual(["bybit"]);
    expect(btc.lowest).toEqual(["binance"]);
    expect(snap.rows.find((r) => r.asset === "ETH")!.rates).toEqual({});
  });

  it("a hanging exchange is cut at the deadline and does not delay the others", async () => {
    const hang: ExchangeAdapter = { id: "okx", fetchFunding: () => new Promise(() => {}) };
    const t0 = Date.now();
    const snap = await collect([ok("binance", 0.0001), hang], [{ asset: "BTC" }], 300);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(snap.exchanges.find((e) => e.exchange === "okx")).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(snap.rows[0].rates.binance).toBeDefined();
  });
  it("partial outage: failed assets are 'unavailable', not 'not listed'", async () => {
    const partial: ExchangeAdapter = {
      id: "okx",
      fetchFunding: async () => ({ rates: [makeFundingRate({ exchange: "okx", asset: "BTC", symbol: "BTC-USDT-SWAP", rawRate: 0.0001, intervalHours: 8, nextFundingTime: null, timestamp: 1 })], unavailable: ["ETH"] }),
    };
    const snap = await collect([partial], [{ asset: "BTC" }, { asset: "ETH" }, { asset: "NOPE" }]);
    expect(snap.exchanges[0]).toMatchObject({ ok: true, unavailableAssets: ["ETH"], missingAssets: ["NOPE"] });
  });
});

describe("serverless freeze protection", () => {
  it("a run that took far longer than the deadline (frozen process) is re-run, not cached", async () => {
    vi.resetModules();
    process.env.EXCHANGE_DEADLINE_MS = "500";
    let calls = 0;
    const realNow = Date.now;
    vi.doMock("@/config/exchanges", () => ({
      venuesFor: () => [{ adapter: { id: "lighter", fetchFunding: async () => {
        calls++;
        if (calls === 1) {
          // simulate a 20 s suspension during the first run
          const shift = realNow() + 20_000;
          Date.now = () => shift + (realNow() - realNow());
          throw new (await import("@/lib/http")).ExchangeError("lighter", "timeout", "frozen");
        }
        Date.now = realNow;
        return { rates: [], unavailable: [] };
      } } }],
    }));
    const { getSnapshot } = await import("@/lib/aggregator");
    const snap = await getSnapshot("crypto");
    Date.now = realNow;
    expect(calls).toBe(2);
    expect(snap.exchanges[0].ok).toBe(true);
    delete process.env.EXCHANGE_DEADLINE_MS;
    vi.doUnmock("@/config/exchanges");
  });
});
