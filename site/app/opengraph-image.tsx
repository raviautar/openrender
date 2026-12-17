import { ImageResponse } from "next/og";

export const alt = "OpenRender: ask for a design, watch it render. The free, open-source alternative to Claude Artifacts.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "linear-gradient(140deg, #1d1b5e 0%, #3b2ba8 45%, #2d58d6 80%, #4fb3f6 110%)",
          color: "#fff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="64" height="64" viewBox="0 0 32 32">
            <rect x="2" y="2" width="28" height="28" rx="8" fill="#ffffff" />
            <circle cx="12.5" cy="12.5" r="3.6" fill="none" stroke="#3d6df2" strokeWidth="2.4" />
            <path d="M18 21.5h5.5M20.75 18.75v5.5" stroke="#7b61ff" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>OpenRender</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 92, lineHeight: 1, letterSpacing: -3, fontWeight: 600 }}>Ask for a design.</div>
          <div style={{ fontSize: 92, lineHeight: 1, letterSpacing: -3, fontWeight: 600, color: "#d9e8ff" }}>Watch it render.</div>
        </div>
        <div style={{ fontSize: 30, color: "#dfe3ff" }}>The free, open-source alternative to Claude Artifacts. Any agent, hosted or local.</div>
      </div>
    ),
    size,
  );
}
