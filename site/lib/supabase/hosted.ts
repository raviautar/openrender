// The hosted OpenRender (host.mjs) behind Next route handlers: one host per server instance, acting as the person
// whose cookies came with the request.

import "server-only";
import path from "node:path";
import { createHost } from "./host.mjs";
import { createClient } from "./server";

type Host = ReturnType<typeof createHost>;
let host: Host | null = null;

// The OpenRender checkout: the repo root, one up from site/ (OPENRENDER_ROOT overrides).
export function repoRoot(): string {
  return process.env.OPENRENDER_ROOT || path.resolve(process.cwd(), "..");
}

export function theHost(): Host {
  return (host ||= createHost({ repoRoot: repoRoot() }));
}

export async function personAndClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const u = data.user;
  return { supabase, user: u ? { id: u.id, email: u.email ?? null, name: (u.user_metadata?.name as string) || u.email || "You" } : null };
}

const DROP = new Set(["content-length", "connection", "transfer-encoding", "keep-alive"]);

// A web Request, answered by OpenRender's own server code for the signed-in person.
export async function serve(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const isViewer = url.pathname.startsWith("/viewer/");
  const ctx = isViewer ? { supabase: null, user: null } : await personAndClient();
  const method = request.method;
  const body = method === "GET" || method === "HEAD" ? null : Buffer.from(await request.arrayBuffer());
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const r = await theHost().handle({ method, url: request.url, headers, body }, ctx);
  if (r.status === 401 && !url.pathname.startsWith("/api/")) {
    return Response.redirect(new URL(`/signin?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
  }
  const out = new Headers();
  for (const [k, v] of Object.entries(r.headers)) if (v != null && !DROP.has(k.toLowerCase())) out.set(k, String(v));
  const empty = method === "HEAD" || r.status === 204 || r.status === 304;
  return new Response(empty ? null : new Uint8Array(r.body), { status: r.status, headers: out });
}
