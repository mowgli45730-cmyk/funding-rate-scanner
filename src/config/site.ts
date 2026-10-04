/**
 * Public URL of the site (canonical, Open Graph, sitemap, robots).
 * Order: SITE_URL env → production default (custom domain) → Vercel URL → localhost.
 * The apex scanfunding.com redirects (308) to www on Vercel, so www is canonical.
 */
export const PRODUCTION_URL = "https://www.scanfunding.com";

export const SITE_URL =
  process.env.SITE_URL ||
  (process.env.VERCEL_ENV === "production"
    ? PRODUCTION_URL
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");
