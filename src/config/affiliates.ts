import type { ExchangeId } from "@/lib/types";

/**
 * ─── AFFILIATE LINKS — single source of truth ───────────────────────────────
 * Links provided by Drice on 2026-09-27. Edit here, or override without a code change
 * with the env var <ID>_AFFILIATE_URL (e.g. LIGHTER_AFFILIATE_URL=...).
 * Empty string = no affiliate link → the venue's official site is used.
 * Links must be https:// on the venue's own domain (see `affiliateDomains` in venues.ts).
 */
export const AFFILIATE_LINKS: Record<ExchangeId, string> = {
  hyperliquid: "https://app.hyperliquid.xyz/join/ARKA",
  lighter: "https://app.lighter.xyz/?referral=1722477D&source=none",
  variational: "https://omni.variational.io/?ref=OMNINCDC65NP",
  aster: "https://www.asterdex.com/en/referral/10480f",
  edgex: "https://pro.edgex.exchange/en-US/referral/104790725",
  grvt: "https://grvt.io/?ref=SO26HXI",
  tradexyz: "", // no affiliate programme → official site is used
  arcus: "https://app.arcus.xyz/ref/ARKA",
  // CEX reference category (V2) — no links yet
  binance: "",
  bybit: "",
  okx: "",
};
