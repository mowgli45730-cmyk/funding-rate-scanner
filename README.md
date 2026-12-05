# Funding Rate Scanner

Compare perpetual funding rates across the **top perp DEX** — Hyperliquid, Aster, Lighter, Variational, edgeX and GRVT — on a single page.

- Real data only, from each venue's **official public API**. No API key, no login, no wallet.
- Every rate converted to a common **8-hour basis** so venues are directly comparable.
- Highest / Lowest per asset, search, sort, auto-refresh (30 s) + manual refresh, "Last updated: XX seconds ago".
- One venue failing never breaks the page (its cells show `N/A` + a notice).
- Venues selected by volume and open interest (DefiLlama, 27/09/2026). CEX (Binance, Bybit, OKX) are kept in the code as a disabled "reference" category for V2.

---

## Quick start (local)

Requirements: **Node.js ≥ 20.9** (LTS 22 recommended).

```bash
npm install
npm run build
npm start                          # http://localhost:3000
```

Dev mode: `npm run dev`. Optional config: copy `.env.example` to `.env.local`.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | 35 unit tests. Each DEX adapter is tested on **real API responses** recorded on 27/09/2026 (`tests/fixtures/dex`), with the expected values recomputed independently. Also covers unit conversions, N/A handling, errors, timeouts, rate limits, aggregator isolation and affiliate config. |
| `npm run test:e2e` | 14 browser tests × desktop + mobile, run against a mock that replays those real recordings. Covers displayed values vs API values, highest/lowest, search, sort, refresh, one venue down (500 / timeout / 429), all down, affiliate links, responsive layout, SEO and hydration. |
| `npm run verify:live` | With the app running, calls every real API **and** the app, then checks that the served values match. Run it from a machine or server that can reach the venues. |
| `npm run record:fixtures` | Re-records real responses into `tests/fixtures/dex`. |

First e2e run: `npx playwright install chromium`.

## Deployment (Vercel)

1. Push the repo to GitHub.
2. vercel.com → *Add New Project* → import the repo (Next.js auto-detected).
3. Env var: `SITE_URL` = your final URL. Affiliate links are already in `src/config/affiliates.ts`.
4. Deploy, then run `npm run verify:live https://your-domain`.

`vercel.json` pins functions to **`fra1` (Frankfurt)**. Any Node host works (`npm run build && npm start`).

## Affiliate links — one file

`src/config/affiliates.ts` is the single source of truth. You can override any link without touching the code by setting `<ID>_AFFILIATE_URL` (for example `LIGHTER_AFFILIATE_URL`); an empty value disables the link.

Links must be `https://` on the venue's own domain (`hyperliquid.xyz`, `asterdex.com`, `lighter.xyz`, `variational.io`, `edgex.exchange`, `grvt.io`). Anything else is ignored: the official site is used instead and a warning is logged. Affiliate links get `rel="sponsored noopener noreferrer"`, and the footer shows the disclosure. Highest / Lowest never depend on affiliation.

## APIs used (all public, no key) — verified by real calls on 27/09/2026

| Venue | Endpoint | Field → unit | Settlement |
|---|---|---|---|
| Hyperliquid | `POST https://api.hyperliquid.xyz/info` `{"type":"metaAndAssetCtxs"}` | `funding` → decimal **per hour** | 1h |
| Aster | `GET https://fapi.asterdex.com/fapi/v1/premiumIndex` + `/fapi/v1/fundingInfo` | `lastFundingRate` → decimal per interval; `fundingIntervalHours` **per symbol** | 1h, 2h, 4h or 8h |
| Lighter | `GET https://mainnet.zklighter.elliot.ai/api/v1/funding-rates` (rows with `exchange:"lighter"`) | `rate` → decimal on an **8h basis** (cross-checked with Hyperliquid's own API) | 1h |
| Variational | `GET https://omni-client-api.prod.ap-northeast-1.variational.io/metadata/stats` | `funding_rate` → **annualized** decimal (0.1095 = 0.01 % / 8h); `funding_interval_s` | 8h (per market) |
| edgeX (V2) | `GET https://edgex-prod-v2.edgex.exchange/api/v2/public/meta/getMetaData` + `/api/v2/public/funding/getLatestFundingRate?contractId=…` | `fundingRate` → decimal per interval; `fundingRateIntervalMin` | 4h |
| GRVT | `POST https://market-data.grvt.io/full/v1/instruments` + `/full/v1/ticker` | `funding_rate` → **percent** per interval; timestamps in **ns** | 8h |

Symbols used: `BTC` on Hyperliquid, Lighter and Variational; `BTCUSDT` on Aster; `BTCUSDC` on edgeX; `BTC_USDT_Perp` on GRVT.

## Normalization

```
percent       = decimal × 100                (GRVT: already percent)
8h percent    = percent × 8 / basis_hours    ← displayed & compared
basis_hours   = settlement interval, except Lighter (8) and Variational (8760 = annualized)
```

This is a linear rescale, **not** an APR/APY. Each cell shows the 8h value, a badge with the settlement interval, and a countdown to the next funding. Tapping an asset shows the exact API value, its basis, the interval and the data timestamp.

Common structure (`src/lib/types.ts`): `exchange, asset, symbol, apiValue, fundingRate, fundingRatePercent, rateBasisHours, fundingIntervalHours, fundingRate8hPercent, nextFundingTime, timestamp`.

## Architecture

```
Venue APIs ─► src/lib/adapters/<venue>.ts   (one isolated adapter each, typed errors)
           ─► src/lib/aggregator.ts        (parallel, per-venue deadline, 10 s cache, stale-while-revalidate)
           ─► src/lib/normalize.ts         (units, 8h basis, highest/lowest)
           ─► GET /api/v1/funding          (normalized JSON snapshot)
           ─► page.tsx (SSR) + Scanner.tsx (search / sort / refresh)
```

- **Add an asset:** one line in `src/config/assets.ts`.
- **Add a venue:** an adapter file, a default symbol rule in `symbols.ts`, one entry in `src/config/exchanges.ts` and its link in `affiliates.ts`. Columns are generated automatically.
- **Enable the CEX category (V2):** the adapters and entries already exist in the registry; set `enabled: true`.

### Ready for V2 (not built)
History and charts, alerts (Telegram / Discord / email), watchlists and accounts, Premium, public API (already versioned `/api/v1`), CEX tab, "Stocks & RWA" tab (TradeXYZ HIP-3 + Lighter / edgeX RWA markets), spread comparison.

## Security

No seed phrase, private key, signature, wallet connection or user API key. Config is server-only, and no user input is ever sent to the venues. Affiliate URLs are restricted to each venue's own domain. The public API exposes error kinds only.

Headers: CSP, HSTS, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. The server cache caps upstream calls whatever the traffic, so venue rate limits are respected (Lighter allows 60 req/min, Variational 10 req/10 s).

## Known limitations

- **Aster:** its API and website answered **HTTP 403 (CloudFront)** from our test location, which points to a geographic block. The adapter follows the official Binance-compatible docs and is unit-tested, but it has **not** been verified on live data. Check it from the production server with `npm run verify:live`. If Aster blocks the server's region, its column shows `N/A`.
- **Variational** has no next-funding field, so that value shows `N/A`. Its annualized unit was inferred and verified against the 0.01 % / 8h baseline; the docs do not state it explicitly.
- **Lighter:** the unit of `/funding-rates` (8h basis) was verified by cross-checking against Hyperliquid's own API. The next funding time is taken as the next full hour, since Lighter settles hourly.
- **edgeX:** AVAX is not listed on V2 (`N/A`). The next funding time is derived as `fundingTime + interval`.
- **Current rates are live estimates** until settlement, and they move every few seconds.
- The 8h basis assumes linear scaling; caps and floors differ between venues.
- Settlement assets differ (USDC on Hyperliquid, edgeX and Lighter; USDT on Aster and GRVT). Funding rates are comparable; prices are not.
- The cache is per server instance.

## License

MIT — see [LICENSE](LICENSE). Live: https://www.scanfunding.com
