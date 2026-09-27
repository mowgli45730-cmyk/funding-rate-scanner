import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const fx = (f: string) => JSON.parse(readFileSync(`tests/fixtures/tradfi/${f}`, "utf8"));
const fmt = (pct: number) => {
  const f = Math.abs(pct).toFixed(4);
  return Number(f) === 0 ? "0.0000%" : `${pct > 0 ? "+" : "-"}${f}%`;
};

test("tabs switch between Crypto and TradFi", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page.getByTestId("tab-crypto")).toHaveAttribute("aria-current", "page");
  await page.getByTestId("tab-tradfi").click();
  await expect(page).toHaveURL(/\/tradfi$/);
  await expect(page.locator("h1")).toHaveText("Gold, oil or index perps: where is funding cheapest?");
  await expect(page).toHaveTitle("TradFi Funding Rates — Gold, Silver, Oil, US100, US500 Perps");
  await page.getByTestId("tab-crypto").click();
  await expect(page.getByTestId(isMobile ? "card-BTC" : "row-BTC")).toBeVisible();
});

test("TradFi page: 5 assets, 5 venues, TradeXYZ values = API (hourly × 8), ETF badges", async ({ page }) => {
  await page.goto("/tradfi");
  await expect(page.locator("tbody tr[data-testid^=row-]")).toHaveCount(5);
  for (const id of ["tradexyz", "lighter", "variational", "edgex", "grvt"]) await expect(page.getByTestId(`trade-${id}`)).toHaveCount(1);
  await expect(page.getByTestId("trade-hyperliquid")).toHaveCount(0);
  await expect(page.getByTestId("trade-aster")).toHaveCount(0);
  await expect(page.getByTestId("row-GOLD")).toContainText("Gold");

  const [meta, ctxs] = fx("tradexyz-metaAndAssetCtxs.json");
  const map: Record<string, string> = { GOLD: "xyz:GOLD", SILVER: "xyz:SILVER", WTI: "xyz:CL", US100: "xyz:XYZ100", US500: "xyz:SP500" };
  for (const [asset, coin] of Object.entries(map)) {
    const funding = Number(ctxs[meta.universe.findIndex((u: any) => u.name === coin)].funding);
    await expect(page.getByTestId(`cell-${asset}-tradexyz`).locator(".rate")).toHaveText(fmt(funding * 800));
  }
  await expect(page.getByTestId("cell-US500-grvt").locator(".badge.proxy")).toHaveText("ETF");
  await expect(page.getByTestId("cell-US100-tradexyz").locator(".badge.proxy")).toHaveText("IDX");
  await expect(page.getByTestId("cell-US500-lighter").locator(".badge.proxy")).toHaveCount(0);
  await expect(page.getByTestId("trade-tradexyz")).toHaveAttribute("href", "https://trade.xyz");
  await expect(page.getByTestId("trade-tradexyz")).not.toHaveAttribute("rel", /sponsored/);
});

test("TradFi search matches labels and API rejects unknown markets", async ({ page }) => {
  await page.goto("/tradfi");
  await page.getByTestId("search").fill("silv");
  await expect(page.locator("tbody tr[data-testid^=row-]")).toHaveCount(1);
  const bad = await page.request.get("/api/v1/funding?market=nope");
  expect(bad.status()).toBe(400);
  const ok = await page.request.get("/api/v1/funding?market=tradfi");
  expect((await ok.json()).market).toBe("tradfi");
});

test("sitemap and robots", async ({ page }) => {
  const sm = await (await page.request.get("/sitemap.xml")).text();
  expect(sm).toContain("/tradfi");
  const rb = await (await page.request.get("/robots.txt")).text();
  expect(rb).toContain("Disallow: /api/");
});
