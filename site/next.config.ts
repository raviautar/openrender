import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The signed-in viewer routes run OpenRender's own server code from the repo root.
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: { "/**": ["../package.json", "../lib/**", "../viewer/**", "../mcp/**"] },
  images: { formats: ["image/avif", "image/webp"] },
  // Teams, Pricing and Lab are gone for good: their old addresses go home instead of a 404.
  async redirects() {
    return [
      ...["teams", "pricing", "lab"].map((s) => ({ source: `/${s}`, destination: "/", permanent: false })),
      { source: "/privacy-policy", destination: "/privacy", permanent: false },
    ];
  },
};

export default nextConfig;
