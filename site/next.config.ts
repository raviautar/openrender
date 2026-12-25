import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { pageSlugs } from "./lib/pages";
import { posts } from "./lib/posts";

// The versions of the viewer this build has the files of: its own, and the one before (scripts/copy-viewer.mjs).
const versions: string[] = (() => { try { return Object.values(JSON.parse(fs.readFileSync(path.join(__dirname, ".viewer-versions.json"), "utf8"))); } catch { return []; } })();

// On every answer: types are what we say they are, and another site learns no more than this one's address from a link.
const SECURE = [
  { key: "x-content-type-options", value: "nosniff" },
  { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
  { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
];
// On every page: only this site's own pages may frame it. A render's own files (/a/<id>/files/ and the
// like) are left out: a board's sandboxed frame has no origin, and a board may frame another file of its render. So are
// the API and /_blob/, which send files too: a header set here wins over the route's own, and would take away the
// sandbox a render's HTML or SVG is sent with (lib/http.mjs).
// No script-src: Next's inline scripts would need a nonce, which a static page can't have.
const FRAMES = "frame-ancestors 'self'; base-uri 'self'; object-src 'none'";
const framed = (csp: string) => [{ key: "x-frame-options", value: "SAMEORIGIN" }, { key: "content-security-policy", value: csp }];

// An address under a page that is drawn by name ([slug]) and isn't one of its names: sent where no route is, so it is a
// 404 at once. The page itself would answer 200 first and say Page not found inside it, which a search engine keeps.
const unknown = (names: string[]) => `(?!(?:${names.join("|")})$)[^/]+`;

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The signed-in viewer routes run OpenRender's own server code from the repo root.
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: {
    "/**": ["../package.json", "../lib/**", "../viewer/**", "../mcp/**", "../skills/**"],
    // The serverless Chromium (packed, unpacked into /tmp on first use) only in the function that runs it: the
    // browser route and the MCP. Opening a design never loads its 80 MB.
    ...Object.fromEntries(["/api/browser", "/api/mcp"].map((r) => [r, ["./node_modules/@sparticuz/chromium/**", "./node_modules/modern-tar/**"]])),
  },
  // Sent by the CDN; no function reads them (each carried them all once more, 17 MB).
  outputFileTracingExcludes: { "/**": ["./public/**"] },
  images: { formats: ["image/avif", "image/webp"] },
  // The viewer's files (copied into public/viewer at build) load in boards and frames of any origin, as the laptop
  // server sends them.
  // What runs a browser goes to its own function (app/api/browser): PNG exports, board pictures, a doc as a file.
  async rewrites() {
    return {
      beforeFiles: [
        // A render's page asks for its files under /of/<version>/ (site/lib/supabase/host.mjs). Only a version this build
        // has the files of is answered; any other is a 404, and the page loads itself again: in the minutes two versions
        // of the site answer, a page never gets one file of the one and the next of the other.
        ...versions.map((v) => ({ source: `/of/${v}/viewer/:path*`, destination: `/at/${v}/viewer/:path*` })),
        // Pages of the versions before asked under /at/, those from before 25 December 2026 under /v/. They get what there is.
        { source: "/v/:version/viewer/:path*", destination: "/at/:version/viewer/:path*" },
        { source: "/api/artifacts/:id/export", destination: "/api/browser/:id/export" },
        { source: "/api/artifacts/:id/thumbs", destination: "/api/browser/:id/thumbs" },
        // The picture a render's page names for a link to it (site/lib/supabase/host-page.mjs), for its owner.
        { source: "/a/:id/picture.jpg", destination: "/api/browser/:id/picture.jpg" },
        { source: "/api/artifacts/:id/doc/export", has: [{ type: "query", key: "format", value: "pdf" }], destination: "/api/browser/:id/doc/export" },
        { source: "/api/artifacts/:id/sheet/export", has: [{ type: "query", key: "format", value: "pdf" }], destination: "/api/browser/:id/sheet/export" },
        // Word and HTML from a link alone: a doc's diagrams need drawing. A page that sent them drawn says here=1
        // (viewer/doc-send.js) and stays in the light function.
        { source: "/api/artifacts/:id/doc/export", has: [{ type: "query", key: "format", value: "(?:docx|html)" }], missing: [{ type: "query", key: "here" }], destination: "/api/browser/:id/doc/export" },
      ],
      // Those files are kept for good (below). After the files: those of the version before that are others now are there
      // under its name (public/at, scripts/copy-viewer.mjs), for the pages open while this one went up.
      afterFiles: [
        { source: "/at/:version/viewer/:path*", destination: "/viewer/:path*" },
        // (after the pages with a folder of their own, before the ones by name)
        { source: `/:page(${unknown(pageSlugs)})`, destination: "/no/such/page" },
        { source: `/blog/:post(${unknown(posts.map((p) => p.slug))})`, destination: "/no/such/page" },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURE },
      { source: "/:path((?!a/|api/|_blob/).*)", headers: framed(`${FRAMES}; form-action 'self'`) },
      // A render's page: its frames inherit its policy, and a form in a dashboard may post elsewhere.
      { source: "/a/:id", headers: framed(FRAMES) },
      { source: "/viewer/:path*", headers: [{ key: "access-control-allow-origin", value: "*" }] },
      // Under its version a file never changes: any change to the viewer is another version (lib/viewer-version.mjs).
      // Only for the versions this build has the files of: a page of another one (open for days, or after a step back) gets
      // what there is, and its browser doesn't keep that under the other's name.
      { source: "/:at(v|at|of)/:version/viewer/:path*", headers: [{ key: "access-control-allow-origin", value: "*" }, { key: "cache-control", value: "no-store" }] },
      ...versions.map((v) => ({ source: `/:at(v|at|of)/${v}/viewer/:path*`, headers: [{ key: "cache-control", value: "public, max-age=31536000, immutable" }] })),
    ];
  },
  // Teams, Pricing, Lab and the demo are gone for good: their old addresses go home instead of a 404.
  async redirects() {
    return [
      ...["teams", "pricing", "lab", "demo"].map((s) => ({ source: `/${s}`, destination: "/", permanent: false })),
      // Pages folded into others: each old address goes to the page that now says it.
      ...Object.entries({
        "why-openrender": "/", developers: "/", designers: "/", "product-managers": "/", founders: "/", writers: "/", students: "/",
        analysts: "/", accessibility: "/", showcase: "/", "vibe-designing": "/", "agent-guide": "/install", workflows: "/install",
        "hosted-vs-local": "/local", "vs-claude-artifacts": "/about", contribute: "/about", "media-kit": "/about", trust: "/privacy",
      }).map(([s, to]) => ({ source: `/${s}`, destination: to, permanent: false })),
      { source: "/privacy-policy", destination: "/privacy", permanent: false },
    ];
  },
};

export default nextConfig;
