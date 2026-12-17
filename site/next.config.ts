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
  // Pages cut to keep the site simple: their old addresses go home instead of a 404.
  async redirects() {
    const gone = [
      "teams", "pricing", "lab", "local", "why-openrender", "developers", "designers", "product-managers", "founders",
      "writers", "students", "analysts", "accessibility", "showcase", "workflows", "vs-claude-artifacts",
      "hosted-vs-local", "vibe-designing", "security", "support", "contribute", "trust", "media-kit", "data-controls",
    ];
    return [
      ...gone.map((s) => ({ source: `/${s}`, destination: "/", permanent: false })),
      { source: "/privacy-policy", destination: "/privacy", permanent: false },
    ];
  },
};

export default nextConfig;
