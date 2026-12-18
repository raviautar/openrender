import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The signed-in viewer routes run OpenRender's own server code from the repo root.
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: {
    "/**": ["../package.json", "../lib/**", "../viewer/**", "../mcp/**"],
    // The serverless Chromium (packed, unpacked into /tmp on first use) only where exports and pictures happen.
    // (Next matches these keys anywhere in a route, so "/a/" is written to match only /a/[...path].)
    ...Object.fromEntries(["/api/artifacts", "/a/\\[", "/api/mcp", "/thumbs/"].map((r) => [r, ["./node_modules/@sparticuz/chromium/**", "./node_modules/modern-tar/**"]])),
  },
  images: { formats: ["image/avif", "image/webp"] },
  // The viewer's files (copied into public/viewer at build) load in boards and frames of any origin, as the laptop
  // server sends them.
  async headers() {
    return [{ source: "/viewer/:path*", headers: [{ key: "access-control-allow-origin", value: "*" }] }];
  },
  // Teams, Pricing and Lab are gone for good: their old addresses go home instead of a 404.
  async redirects() {
    return [
      ...["teams", "pricing", "lab"].map((s) => ({ source: `/${s}`, destination: "/", permanent: false })),
      { source: "/privacy-policy", destination: "/privacy", permanent: false },
    ];
  },
};

export default nextConfig;
