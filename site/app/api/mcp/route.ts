import { after } from "next/server";
import { createMcp } from "@/lib/supabase/agent.mjs";
import { personAndClient, repoRoot, theHost, useBrowserHere } from "@/lib/supabase/hosted";

import { siteUrl } from "@/lib/supabase/env";

// This function carries the Chromium (next.config.ts): exports through the MCP run here.
useBrowserHere();

// The hosted OpenRender MCP: Streamable HTTP, stateless, JSON answers. Authorization: Bearer <agent token> (made on
// /connect); every tool acts for that token's person only. initialize gives the client an Mcp-Session-Id, which it sends
// back on every later call: nothing is kept under it here, it only tells which renders one conversation made
// (agent.mjs madeIn), so any id is taken and none is ever refused.
let mcp: ReturnType<typeof createMcp> | null = null;
const MAX_CALL = 4.4 * 1024 * 1024;

export async function POST(request: Request) {
  let ctx;
  try { ctx = await personAndClient(request); } catch (e) {
    if ((e as { status?: number })?.status !== 503) throw e;
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: (e as Error).message } }, { status: 503, headers: { "retry-after": "5" } });
  }
  if (!ctx.user) {
    const at = `${siteUrl(request)}/connect`;
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: request.headers.get("authorization")
        ? `The token in the Authorization header doesn't work: it was deleted, or not copied whole. The person makes a new one at ${at}; the header is Authorization: Bearer ort_...`
        : `Add your OpenRender agent token: Authorization: Bearer ort_... (the person makes one at ${at})` } },
      { status: 401 },
    );
  }
  // More than the platform lets through in one request (4.5 MB on Vercel; next dev takes more): said, not "parse error".
  const text = await request.text();
  if (text.length > MAX_CALL) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `This call is ${(text.length / 1048576).toFixed(1)} MB; the hosted site takes at most 4 MB in one call. A file of more than 3 MB is imported on the page: New, Import.` } }, { status: 413 });
  }
  let body: unknown;
  try { body = JSON.parse(text); } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error: the body is not JSON" } }, { status: 400 });
  }
  mcp ||= createMcp({ host: theHost(), repoRoot: repoRoot(), siteUrl: siteUrl(request) });
  const sent = request.headers.get("mcp-session-id");
  const starts = !sent && (Array.isArray(body) ? body : [body]).some((m) => !!m && typeof m === "object" && (m as { method?: unknown }).method === "initialize");
  const given = starts ? crypto.randomUUID() : null;
  const r = await mcp.handle(body, { ...ctx, mcpSession: sent || given });
  // What it read or did, for the person's open page ("Claude is reading"): sent once this answer has gone.
  const signs = theHost().takeSigns(ctx.user.id);
  if (signs.length) after(() => theHost().sendSigns(ctx.user.id, signs));
  const session: Record<string, string> = given ? { "mcp-session-id": given } : {};
  if (r.json == null) return new Response(null, { status: 202, headers: session });
  return Response.json(r.json, { status: r.status, headers: { "cache-control": "no-store", ...session } });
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
