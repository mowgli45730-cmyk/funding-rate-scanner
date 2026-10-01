import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const MOCK = "http://127.0.0.1:4010";
const APP = "http://127.0.0.1:3100";
const ctl = (q: string) => fetch(`${MOCK}/__control?${q}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The server serves stale-while-revalidate: expire the cache, trigger a refresh, wait for it to land. */
async function settle() {
  await sleep(1100);
  await fetch(`${APP}/api/v1/funding`); // serves stale + triggers a background refresh
  await sleep(2300);                    // refresh lands (deadline 2s) — page & API share one cache
}
const fixture = (f: string) => JSON.parse(readFileSync(`tests/fixtures/dex/${f}`, "utf8"));

test.beforeEach(async () => {
  await ctl("reset=1");
  await settle();
});

async function cellText(page: Page, asset: string, ex: string) {
  return (await page.getByTestId(`cell-${asset}-${ex}`).locator(".rate").innerText()).trim();
}

const fmt = (pct: number) => {
  const f = Math.abs(pct).toFixed(4);
  return Number(f) === 0 ? "0.0000%" : `${pct > 0 ? "+" : "-"}${f}%`;
};

test("SEO basics: title, description, H1, OG, favicon", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Funding Rate Scanner — Compare Crypto Funding Rates");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Compare real-time crypto perpetual funding rates across major exchanges.");
  await expect(page.locator("h1")).toHaveText("Where is your long or short cheapest to hold?");
  await expect(page.getByText(/Compare perpetual funding rates across major crypto exchanges/)).toBeVisible();
  await expect(page.locator(".brand-name")).toHaveText("Funding Rate Scanner");
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"]')).toHaveCount(1);
});

test("displayed values match the recorded API data (units + 8h normalization)", async ({ page }) => {
  await page.goto("/");
  const assets = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ADA", "AVAX", "LINK", "SUI"];
  // Hyperliquid: hourly decimal → ×8
  const [meta, ctxs] = fixture("hyperliquid-metaAndAssetCtxs.json");
  for (const [i, u] of meta.universe.entries()) {
    if (!assets.includes(u.name) || u.isDelisted) continue;
    expect(await cellText(page, u.name, "hyperliquid"), `hl ${u.name}`).toBe(fmt(Number(ctxs[i].funding) * 100 * 8));
  }
  // Lighter: decimal already on an 8h basis
  for (const r of fixture("lighter-funding-rates.json").funding_rates) {
    if (r.exchange !== "lighter" || !assets.includes(r.symbol)) continue;
    expect(await cellText(page, r.symbol, "lighter"), `lighter ${r.symbol}`).toBe(fmt(Number(r.rate) * 100));
  }
  // Variational: annualized decimal → × 100 × 8 / 8760
  for (const l of fixture("variational-stats.json").listings) {
    expect(await cellText(page, l.ticker, "variational"), `variational ${l.ticker}`).toBe(fmt((Number(l.funding_rate) * 100 * 8) / 8760));
  }
  // edgeX: decimal per interval (minutes)
  const em = fixture("edgex-meta.json").data.contractList;
  for (const f of fixture("edgex-funding.json").data) {
    const asset = em.find((c: any) => c.contractId === f.contractId).contractName.replace(/USDC$/, "");
    expect(await cellText(page, asset, "edgex"), `edgex ${asset}`).toBe(fmt((Number(f.fundingRate) * 100 * 8) / (Number(f.fundingRateIntervalMin) / 60)));
  }
  expect(await cellText(page, "AVAX", "edgex")).toBe("N/A"); // not listed on edgeX
  // GRVT: percent per interval
  const gi = new Map<string, number>(fixture("grvt-instruments.json").body.result.map((i: any) => [i.instrument, i.funding_interval_hours]));
  for (const [inst, t] of Object.entries<any>(fixture("grvt-tickers.json"))) {
    if (inst === "__unknown__") continue;
    expect(await cellText(page, inst.split("_")[0], "grvt"), `grvt ${inst}`).toBe(fmt((Number(t.body.result.funding_rate) * 8) / gi.get(inst)!));
  }
  // Aster: no recording available → must show N/A, never a made-up value
  expect(await cellText(page, "BTC", "aster")).toBe("N/A");
});

test("highest / lowest are consistent with the row values", async ({ page }) => {
  await page.goto("/");
  const res = await page.request.get("/api/v1/funding");
  const snap = await res.json();
  for (const row of snap.rows) {
    const vals = Object.entries<any>(row.rates).map(([ex, r]) => [ex, r.fundingRate8hPercent] as const);
    if (vals.length < 2) continue;
    const max = Math.max(...vals.map((v) => v[1]));
    const min = Math.min(...vals.map((v) => v[1]));
    expect(row.tie).toBe(max === min);
    for (const ex of row.highest) expect(row.rates[ex].fundingRate8hPercent).toBe(max);
    for (const ex of row.lowest) expect(row.rates[ex].fundingRate8hPercent).toBe(min);
    expect(row.highest).toEqual(vals.filter((v) => v[1] === max).map((v) => v[0]));
    const label = await page.getByTestId(`hi-${row.asset}`).locator(".ex").textContent().catch(() => null);
    if (label !== null) {
      if (row.tie) expect(label).toBe("All equal");
      else if (row.highest.length > 1) expect(label).toBe(`${row.highest.length} venues`);
    }
  }
});

test("search filters assets", async ({ page, isMobile }) => {
  await page.goto("/");
  await page.getByTestId("search").fill("sol");
  await expect(page.locator("tbody tr[data-testid^=row-]")).toHaveCount(1);
  await expect(page.getByTestId(isMobile ? "card-SOL" : "row-SOL")).toBeVisible();
  if (isMobile) await expect(page.locator("[data-testid^=card-]")).toHaveCount(1);
  await page.getByTestId("search").fill("zzzz");
  if (!isMobile) await expect(page.getByTestId("empty")).toBeVisible();
  else await expect(page.getByTestId("cards")).toContainText("No asset matches");
  await page.getByTestId("search").fill("");
  await expect(page.locator("tbody tr[data-testid^=row-]")).toHaveCount(10);
});

async function orderedAssets(page: Page) {
  return page.locator("tbody tr[data-testid^=row-]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.slice(4)));
}

test("sorting: asset, exchange column, highest, lowest", async ({ page, isMobile }) => {
  await page.goto("/");
  const snap = await (await page.request.get("/api/v1/funding")).json();
  const sortBy = async (key: string, dir: "asc" | "desc") => {
    if (isMobile) await page.getByTestId("sort-select").selectOption(`${key}:${dir}`);
    else {
      const btn = key === "asset" ? page.getByRole("button", { name: /^Asset/ }) : page.getByTestId(`sort-${key}`);
      await btn.click();
      const th = btn.locator("xpath=ancestor::th");
      if ((await th.getAttribute("aria-sort")) !== (dir === "asc" ? "ascending" : "descending")) await btn.click();
    }
  };
  const valueOf = (asset: string, key: string) => {
    const row = snap.rows.find((r: any) => r.asset === asset);
    const ex = key === "highest" ? row.highest[0] : key === "lowest" ? row.lowest[0] : key;
    return ex ? row.rates[ex]?.fundingRate8hPercent ?? null : null;
  };
  const isSorted = (list: string[], key: string, dir: string) => {
    const vals = list.map((a) => valueOf(a, key)).filter((v) => v !== null) as number[];
    const nullsLast = list.findIndex((a) => valueOf(a, key) === null);
    if (nullsLast >= 0) expect(list.slice(nullsLast).every((a) => valueOf(a, key) === null)).toBe(true);
    for (let i = 1; i < vals.length; i++) expect(dir === "asc" ? vals[i] >= vals[i - 1] : vals[i] <= vals[i - 1]).toBe(true);
  };

  expect(await orderedAssets(page)).toEqual(["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ADA", "AVAX", "LINK", "SUI"]); // default = configured order
  await sortBy("asset", "desc");
  const desc = await orderedAssets(page);
  expect(desc).toEqual([...desc].sort().reverse());

  for (const key of ["lighter", "hyperliquid", "highest", "lowest"]) {
    for (const dir of ["desc", "asc"] as const) {
      await sortBy(key, dir);
      isSorted(await orderedAssets(page), key, dir);
    }
  }
});

test("refresh: manual button refetches and 'Last updated' counts up", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("last-updated")).toContainText(/Last updated: \d+ seconds? ago/);
  await page.waitForTimeout(2200);
  const before = await page.getByTestId("last-updated").innerText();
  const req = page.waitForResponse((r) => r.url().includes("/api/v1/funding") && r.status() === 200);
  await page.getByTestId("refresh").click();
  await req;
  await expect(page.getByTestId("last-updated")).not.toHaveText(before);
  await expect(page.getByTestId("last-updated")).toContainText(/Last updated: [0-3] seconds? ago/);
});

for (const mode of ["500", "timeout", "429"]) {
  test(`an exchange down (${mode}) does not break the page`, async ({ page }) => {
    await ctl(`down=lighter&mode=${mode}`);
    await settle();
    await page.goto("/");
    await expect(page.getByTestId("down-lighter")).toBeVisible();
    await expect(page.getByTestId("cell-BTC-lighter")).toContainText("N/A");
    await expect(page.getByTestId("cell-BTC-grvt").locator(".rate")).toHaveText(/^[+-]?\d\.\d{4}%$/);
    await expect(page.getByTestId("cell-BTC-hyperliquid").locator(".rate")).toHaveText(/^[+-]?\d\.\d{4}%$/);
  });
}

test("no hydration errors or console errors on load", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);
});

test("all exchanges down: page still renders with N/A, no crash", async ({ page }) => {
  for (const ex of ["hyperliquid", "lighter", "variational", "edgex", "grvt", "arcus"]) await ctl(`down=${ex}&mode=500`);
  await settle();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByTestId("cell-ETH-variational")).toContainText("N/A");
  await expect(page.getByTestId("hi-ETH")).toHaveText("N/A");
  expect(errors).toEqual([]);
});

test("affiliate links: configured links are used and marked sponsored; invalid link → official site; disclosure shown", async ({ page }) => {
  await page.goto("/");
  const expected: Record<string, string> = {
    hyperliquid: "https://app.hyperliquid.xyz/join/ARKA",
    lighter: "https://app.lighter.xyz/?referral=1722477D&source=none",
    variational: "https://omni.variational.io/?ref=OMNINCDC65NP",
    aster: "https://www.asterdex.com/en/referral/10480f",
    edgex: "https://pro.edgex.exchange/en-US/referral/104790725",
  };
  for (const [id, href] of Object.entries(expected)) {
    await expect(page.getByTestId(`trade-${id}`)).toHaveAttribute("href", href);
    await expect(page.getByTestId(`trade-${id}`)).toHaveAttribute("rel", /sponsored/);
  }
  // GRVT link overridden in the e2e env with a wrong domain → rejected → official site, not sponsored
  await expect(page.getByTestId("trade-grvt")).toHaveAttribute("href", "https://grvt.io");
  await expect(page.getByTestId("trade-grvt")).not.toHaveAttribute("rel", /sponsored/);
  await expect(page.getByText(/Some exchange links may be affiliate links/)).toBeVisible();
  await expect(page.getByTestId("vol-hyperliquid")).toHaveText("24h vol $3.0B");
  await expect(page.getByTestId("vol-hyperliquid")).toHaveAttribute("title", /7d \$56\.03B · 30d \$209\.12B · Open interest \$8\.46B/);
});

test("responsive: no page-level horizontal overflow, table scrolls inside its container", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (test.info().project.name === "mobile") {
    // Mobile: cards instead of the table, answer first, 6 cards then "Show more"
    await expect(page.getByTestId("card-BTC")).toBeVisible();
    await expect(page.getByTestId("m-hi-BTC")).toBeVisible();
    await expect(page.locator("[data-testid^=card-]")).toHaveCount(6);
    await page.getByTestId("show-more").click();
    await expect(page.locator("[data-testid^=card-]")).toHaveCount(10);
  } else {
    await expect(page.getByTestId("row-BTC")).toBeVisible();
    await expect(page.getByTestId("stats")).toContainText("Widest spread");
  }
  await page.screenshot({ path: `test-results/screenshot-${test.info().project.name}.png`, fullPage: true });
});

test("row details show API value, interval, next funding and timestamp", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop table only (mobile shows cards)");
  await page.goto("/");
  await page.getByTestId("row-BTC").getByRole("button").first().click();
  await expect(page.locator(".details")).toContainText("API value");
  await expect(page.locator(".details")).toContainText("Next funding");
  await expect(page.locator(".details")).toContainText("Updated");
});
