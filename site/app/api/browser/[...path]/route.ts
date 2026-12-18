import { probeVariants, serve, useBrowserHere } from "@/lib/supabase/hosted";

useBrowserHere();

// What runs a browser (next.config.ts rewrites it here from /api/artifacts/...): PNG exports, board pictures, a doc
// as PDF. Its own function, the only one with the serverless Chromium, so opening a design stays light.
function asArtifacts(request: Request): Request {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/browser/")) return request;
  url.pathname = "/api/artifacts/" + url.pathname.slice("/api/browser/".length);
  return new Request(url, request);
}

const handler = (request: Request) => serve(asArtifacts(request));
export const GET = (request: Request) => new URL(request.url).pathname === "/api/browser/probe" ? probeVariants() : handler(request);
export const HEAD = handler;
export const POST = handler;

// A capture can take a while, and pictures are kept after the response: room for both.
export const maxDuration = 120;
