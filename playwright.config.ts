import { defineConfig, devices } from "@playwright/test";

const MOCK = "http://127.0.0.1:4010";
const APP_PORT = 3100;

/**
 * E2E runs the production build against a mock upstream that replays REAL recorded
 * exchange responses (tests/fixtures/recorded), so results are deterministic and
 * failures (down / timeout / 429) can be injected.
 * Set PW_CHROMIUM_PATH to use a pre-installed Chromium.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    { command: "node tests/mock/upstream.mjs", url: `${MOCK}/__control`, reuseExistingServer: true },
    {
      command: `npx next start -p ${APP_PORT}`,
      url: `http://127.0.0.1:${APP_PORT}/api/v1/funding`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        HYPERLIQUID_API_BASE: `${MOCK}/hyperliquid`,
        LIGHTER_API_BASE: `${MOCK}/lighter`,
        VARIATIONAL_API_BASE: `${MOCK}/variational`,
        ASTER_API_BASE: `${MOCK}/aster`,
        EDGEX_API_BASE: `${MOCK}/edgex`,
        GRVT_API_BASE: `${MOCK}/grvt`,
        ARCUS_API_BASE: `${MOCK}/arcus`,
        CACHE_TTL_MS: "1000",
        EXCHANGE_TIMEOUT_MS: "1500",
        EXCHANGE_DEADLINE_MS: "2000",
        GRVT_AFFILIATE_URL: "https://evil.example.com/not-grvt", // must be rejected (wrong domain) → official site
      },
    },
  ],
});
