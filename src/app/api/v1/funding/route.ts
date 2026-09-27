import { NextResponse } from "next/server";
import { getSnapshot } from "@/lib/aggregator";

export const dynamic = "force-dynamic";

/** GET /api/v1/funding — normalized funding snapshot for all configured assets and exchanges. */
export async function GET() {
  try {
    const snapshot = await getSnapshot();
    return NextResponse.json(snapshot, {
      // Short CDN cache only; the server-side cache is what protects the exchanges.
      headers: { "Cache-Control": "public, s-maxage=5, stale-while-revalidate=5" },
    });
  } catch (err) {
    console.error("[funding] aggregation failed", err);
    return NextResponse.json({ error: "aggregation_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
