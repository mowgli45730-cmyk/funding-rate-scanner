// Tweet media from REAL production snapshots (/tmp/claude-0/media/{crypto,tradfi}.json).
// The local app's /api/v1/funding is intercepted and answered with the prod snapshot.
import { chromium } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";

const OUT = "/tmp/claude-0/media/v32";
mkdirSync(OUT, { recursive: true });
const snap = { crypto: JSON.parse(readFileSync("/tmp/claude-0/media/crypto.json")), tradfi: JSON.parse(readFileSync("/tmp/claude-0/media/tradfi.json")) };
const BASE = "http://127.0.0.1:3300";

async function wire(page) {
  await page.route("**/api/v1/funding**", (route) => {
    const m = new URL(route.request().url()).searchParams.get("market") === "tradfi" ? "tradfi" : "crypto";
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...snap[m], fetchedAt: Date.now() - 2000 }) });
  });
}
async function load(page, path) {
  await page.goto(BASE + path);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /refresh/i }).first().click();
  await page.waitForTimeout(1200);
}

const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });

// Stills
for (const [name, path, vp, full] of [
  ["01-crypto-desktop-16x9", "/", { width: 1600, height: 900 }, false],
  ["03-tradfi-desktop-16x9", "/tradfi", { width: 1600, height: 900 }, false],
  ["04-crypto-mobile", "/", { width: 390, height: 844 }, false],
]) {
  const p = await b.newPage({ viewport: vp, deviceScaleFactor: 2 });
  await wire(p);
  await load(p, path);
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
  await p.close();
}

// Demo video (1280x720)
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: `${OUT}/video`, size: { width: 1280, height: 720 } } });
const p = await ctx.newPage();
await wire(p);
const t0 = Date.now();
await load(p, "/");
console.log("trim_start_s", ((Date.now() - t0) / 1000).toFixed(2));
await p.waitForTimeout(1800);
await p.getByRole("columnheader", { name: /highest/i }).first().click().catch(() => {});
await p.waitForTimeout(1800);
const search = p.getByRole("searchbox").first();
await search.click();
await search.pressSequentially("sol", { delay: 180 });
await p.waitForTimeout(1600);
await search.fill("");
await p.waitForTimeout(500);
await p.getByRole("link", { name: "TradFi" }).first().click();
await p.waitForTimeout(900);
await p.getByRole("button", { name: /refresh/i }).first().click();
await p.waitForTimeout(3200);
await ctx.close();
console.log("total_s", ((Date.now() - t0) / 1000).toFixed(2));
await b.close();
