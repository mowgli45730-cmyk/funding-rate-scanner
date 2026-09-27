import { ImageResponse } from "next/og";

export const alt = "Funding Rate Scanner — Compare Crypto Funding Rates";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#0b0e13", color: "#e8edf5", fontFamily: "sans-serif" }}>
        <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -2 }}>Funding Rate Scanner</div>
        <div style={{ fontSize: 36, color: "#8b95a7", marginTop: 20 }}>Compare perpetual funding rates across major crypto exchanges.</div>
        <div style={{ display: "flex", gap: 24, marginTop: 56, fontSize: 30 }}>
          {["Binance", "Bybit", "OKX", "Hyperliquid"].map((n) => (
            <div key={n} style={{ padding: "12px 24px", border: "2px solid #232a36", borderRadius: 14, color: "#2ee6a6" }}>{n}</div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
