import { createMcp } from "@/lib/supabase/agent.mjs";
import { personAndClient, repoRoot, theHost, useBrowserHere } from "@/lib/supabase/hosted";

import { siteUrl } from "@/lib/supabase/env";

// This function carries the Chromium (next.config.ts): exports through the MCP run here.
useBrowserHere();

// The hosted OpenRender MCP: Streamable HTTP, stateless, JSON answers. Authorization: Bearer <agent token> (made on
// /connect); every tool acts for that token's person only.
let mcp: ReturnType<typeof createMcp> | null = null;

export async function POST(request: Request) {
  let ctx;
  try { ctx = await personAndClient(request); } catch (e) {
    if ((e as { status?: number })?.status !== 503) throw e;
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: (e as Error).message } }, { status: 503, headers: { "retry-after": "5" } });
  }
  if (!ctx.user) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Add your OpenRender agent token: Authorization: Bearer ort_... (make one at /connect)" } },
      { status: 401 },
    );
  }
  let body: unknown;
  try { body = await request.json(); } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400 });
  }
  mcp ||= createMcp({ host: theHost(), repoRoot: repoRoot(), siteUrl: siteUrl(request) });
  const r = await mcp.handle(body, ctx);
  if (r.json == null) return new Response(null, { status: 202 });
  return Response.json(r.json, { status: r.status, headers: { "cache-control": "no-store" } });
}

// No server-to-client stream: every answer comes back on its POST.
export async function GET() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}

// Exports and board pictures run a browser, and pictures are kept after the response: room for both.
export const maxDuration = 120;
