import { NextResponse } from "next/server";
import { getSnapshot } from "@/lib/aggregator";

export const dynamic = "force-dynamic";

/** GET /api/v1/funding?market=crypto|tradfi — normalized funding snapshot for one page (default: crypto). */
export async function GET(req: Request) {
  const param = new URL(req.url).searchParams.get("market") ?? "crypto";
  if (param !== "crypto" && param !== "tradfi") {
    return NextResponse.json({ error: "unknown_market" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const snapshot = await getSnapshot(param);
    return NextResponse.json(snapshot, {
      // Short CDN cache only; the server-side cache is what protects the exchanges.
      headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=5" },
    });
  } catch (err) {
    console.error("[funding] aggregation failed", err);
    return NextResponse.json({ error: "aggregation_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
