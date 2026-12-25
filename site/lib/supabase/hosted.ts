// The hosted OpenRender (host.mjs) behind Next route handlers: one host per server instance, acting as the person
// whose cookies came with the request.

import "server-only";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { createHost, HostError, type HostBrowser, type HostUser } from "./host.mjs";
import { createClient } from "./server";
import { isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { claimsSoon } from "./claims.mjs";
import { NO_ANSWER, personForToken, tokenOf, type Agent } from "./agent.mjs";
import { serviceClient } from "./service";
import { nameAndPhoto } from "./person";
import { createClient as createServiceClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { FILE_PASS, PASS_BLOB, PASS_PATH, readFontKey, readPass, withFontKeys } from "./file-pass.mjs";

type Host = ReturnType<typeof createHost>;
let host: Host | null = null;

// The OpenRender checkout: the repo root, one up from site/ (OPENRENDER_ROOT overrides).
export function repoRoot(): string {
  return process.env.OPENRENDER_ROOT || path.resolve(process.cwd(), "..");
}

// The browser for PNG and PDF exports and board pictures. On Vercel: the serverless Chromium in
// @sparticuz/chromium, unpacked into /tmp the first time a request needs it. Elsewhere: OPENRENDER_BROWSER, if set
// (none by default, as before). Its flags skip the ones that turn web security off: boards are people's own HTML.
// Set by the routes whose function carries the Chromium (app/api/browser, app/api/mcp), before the host is made.
let browserHere = false;
export function useBrowserHere() { browserHere = true; }

const SKIP_FLAGS = /^--(headless|disable-web-security|allow-running-insecure-content)/;
function hostBrowser(): HostBrowser | null {
  if (process.env.OPENRENDER_BROWSER === "none") return null;
  if (process.env.VERCEL) {
    // Only the function that carries it (next.config.ts: the browser route and the MCP) has one.
    if (!browserHere) return null;
    let ready: Promise<string> | null = null;
    return {
      path: path.join("/tmp", "chromium"),
      ready: () => (ready ||= (async () => {
        // Out of the build's sight, so only the routes next.config.ts gives it carry its 80 MB (sign-in doesn't).
        const name = ["@sparticuz", "chromium"].join("/");
        const { default: chromium } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ name);
        chromium.setGraphicsMode = false;
        // A function's /dev/shm is tiny and its home folder read-only: Chromium writes to /tmp instead.
        if (!process.env.HOME || !process.env.HOME.startsWith("/tmp")) process.env.HOME = "/tmp";
        // Chromium's own log goes to stderr, so a failed picture's log line says why.
        process.env.OPENRENDER_BROWSER_ARGS = JSON.stringify([...(chromium.args as string[]).filter((a: string) => !SKIP_FLAGS.test(a)), "--disable-dev-shm-usage", "--enable-logging=stderr", "--log-level=0"]);
        // Its --screenshot and --print-to-pdf modes hang here; the DevTools protocol on a pipe works (lib/cdp.mjs).
        process.env.OPENRENDER_BROWSER_CDP = "1";
        return chromium.executablePath();
      })().catch((e) => { ready = null; throw e; })),
    };
  }
  const local = process.env.OPENRENDER_BROWSER?.trim();
  return local ? { path: local, ready: async () => local } : null;
}

// Exports are offered wherever a browser runs them: on Vercel, the browser function.
const offersExport = () => process.env.OPENRENDER_BROWSER !== "none" && (!!process.env.VERCEL || !!process.env.OPENRENDER_BROWSER?.trim());

export function theHost(): Host {
  return (host ||= createHost({ repoRoot: repoRoot(), browser: hostBrowser(), offersExport: offersExport(), hashedFiles: process.env.OPENRENDER_HASHED_FILES === "on" }));
}

// agent: which one asks, with a token.
type Person = { supabase: SupabaseClient; user: HostUser & { email: string | null }; agent?: Agent } | { supabase: null; user: null; agent?: undefined };

// The signed-in person and a client acting as them; nobody when Supabase isn't set up or the session is gone. A
// request with an Authorization header acts as its agent token's person (Bearer ort_...) or as nobody.
export async function personAndClient(request?: Request): Promise<Person> {
  if (!isConfigured()) return { supabase: null, user: null };
  // With an Authorization header only the bearer counts, never the cookie: a bad or revoked token is nobody.
  if (request?.headers.has("authorization")) {
    const token = tokenOf(request.headers);
    if (!token) return { supabase: null, user: null };
    return (await personForToken(supabaseUrl(), supabaseAnonKey(), token, { service: serviceClient() })) as Person;
  }
  // getClaims checks the session's token against the project's signing keys here, without a trip to Supabase Auth on
  // every request (a design's page makes dozens). Row level security checks the same token for every read and write.
  const supabase = await createClient();
  const { data, error } = await claimsSoon(supabase);
  if (isAuthRetryableFetchError(error)) throw new HostError(503, NO_ANSWER);
  const c = data?.claims;
  if (!c?.sub) return { supabase: null, user: null };
  const email = typeof c.email === "string" ? c.email : null;
  const meta = (c.user_metadata || {}) as Record<string, unknown>;
  return { supabase, user: { id: c.sub, email, ...nameAndPhoto(meta, email) } };
}

const DROP = new Set(["content-length", "connection", "transfer-encoding", "keep-alive"]);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// A plain page for a render that isn't there (or isn't yours) and for errors, in the site's colours.
function page(status: number, title: string, line: string, before = "", after = "", main = `<a href="/renders">Go to your renders</a>`): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title.replace(/<[^>]+>/g, ""))} · OpenRender</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6fd;color:#121a33;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:440px;margin:24px;padding:40px 36px;background:#fff;border:1px solid #e3e9f5;border-radius:18px;text-align:center}
h1{font:400 38px/1.05 "Iowan Old Style",Georgia,serif;letter-spacing:-.03em;margin:0 0 10px}h1 em{color:#3d6df2}
p{margin:0 0 24px;color:#55617d}.who{margin:-8px 0 22px;font-size:14px}.who b{color:#121a33;font-weight:600;word-break:break-all}
.alt{display:block;margin:14px auto 0;padding:0;border:0;background:none;color:#3d6df2;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.alt:focus-visible{outline:2px solid #3d6df2;outline-offset:2px;border-radius:4px}a,.go{display:inline-block;padding:10px 18px;border:0;border-radius:999px;background:#121a33;color:#fff;text-decoration:none;font:inherit;font-weight:600;cursor:pointer}a.alt{background:none;color:#3d6df2;padding:0;margin-top:14px;font-size:14px}
a:focus-visible{outline:2px solid #3d6df2;outline-offset:2px}</style></head>
<body><main><h1>${title}</h1><p>${esc(line)}</p>${before}${main}${after}</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// The person a file pass (or a font's own key) stands for, for a GET of a render's files they own, acting through a service client (the
// owner is checked here, since that client is not held back by row level security); nobody otherwise.
let service: SupabaseClient | null = null;
async function personForPass(request: Request, url: URL): Promise<Person> {
  const nobody = { supabase: null, user: null } as const;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !isConfigured() || (request.method !== "GET" && request.method !== "HEAD")) return nobody;
  const m = PASS_PATH.exec(url.pathname), blob = PASS_BLOB.test(url.pathname);
  if (!m && !blob) return nobody;
  const value = new RegExp(`(?:^|;\\s*)${FILE_PASS}=([^;]+)`).exec(request.headers.get("cookie") || "")?.[1];
  const pass = (await readPass(secret, value ? decodeURIComponent(value) : undefined)) || (await readFontKey(secret, url.searchParams.get("k") || undefined, url.pathname));
  if (!pass) return nobody;
  service ||= createServiceClient(supabaseUrl(), secret, { auth: { persistSession: false, autoRefreshToken: false } });
  if (m) {
    const { data, error } = await service.from("renders").select("owner_id").eq("id", m[1] || m[2]).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(503, NO_ANSWER);
    if (!data || data.owner_id !== pass.userId) return nobody;
  }
  return { supabase: service, user: { id: pass.userId, email: null, name: null } };   // name: what their session said
}

// What a frame shows or a stylesheet it loads: the fonts it names get their keys (file-pass.mjs). Not for the page's own
// script, which reads a board to write it back.
const FRAMED = new Set(["iframe", "frame", "document", "style"]);
async function keyedFonts(request: Request, url: URL, userId: string, r: { status: number; headers: Record<string, unknown>; body: Uint8Array }) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY, type = String(r.headers["content-type"] || "");
  if (!secret || r.status !== 200 || !FRAMED.has(request.headers.get("sec-fetch-dest") || "") || !/^text\/(html|css)\b/.test(type) || !PASS_PATH.test(url.pathname)) return r.body;
  const text = Buffer.from(r.body).toString("utf8"), out = await withFontKeys(secret, userId, text, url.href);
  return out === text ? r.body : Buffer.from(out);
}

// A page that goes ahead, with its end when that is there (a render's page: host.mjs firstAnswers).
const inTwo = (first: Uint8Array, more: Promise<Uint8Array>) => new ReadableStream<Uint8Array>({
  async start(to) {
    to.enqueue(first);
    try { to.enqueue(new Uint8Array(await more)); to.close(); } catch {}      // (they left meanwhile)
  },
});

// A web Request, answered by OpenRender's own server code for the signed-in person.
export async function serve(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const isApi = url.pathname.startsWith("/api/");
  try {
    const isViewer = url.pathname.startsWith("/viewer/");
    let ctx: Person = isViewer ? { supabase: null, user: null } : await personAndClient(request);
    // A board's own files, asked for from its sandboxed frame (no session cookie there): the file pass instead.
    if (!ctx.user && !isViewer) ctx = await personForPass(request, url);
    const method = request.method;
    const body = method === "GET" || method === "HEAD" ? null : Buffer.from(await request.arrayBuffer());
    const headers: Record<string, string> = {};
    request.headers.forEach((v, k) => { headers[k] = v; });
    const r = await theHost().handle({ method, url: request.url, headers, body, signal: request.signal }, ctx);
    // Board pictures queued by this request are taken after the response and kept for every instance.
    if (ctx.user && /\/(thumbs|export)(\/|$)|^\/api\/artifacts\/?$/.test(url.pathname)) after(() => theHost().settle(ctx.supabase, ctx.user));
    if (!isApi && !isViewer) {
      // A page goes to sign in and comes back. A file asked for by a page or a board says 401: the sign-in page would be
      // taken for it.
      const asked = request.headers.get("sec-fetch-dest");
      if (r.status === 401 && asked && asked !== "document") return new Response("You're signed out. Sign in again to see this.", { status: 401, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
      if (r.status === 401) return Response.redirect(new URL(`/signin?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
      // A link someone sent: renders are private to whoever made them, so say that, say who's signed in here, and offer
      // the account the link may have been meant for.
      if (r.status === 404 && /^\/a\/[^/]+\/?$/.test(url.pathname)) {
        // One of your own, in the Trash (a bookmark, an old tab): say so and offer it back.
        let id = "";
        try { id = decodeURIComponent(url.pathname.split("/")[2] || ""); } catch {}
        if (ctx.user && ctx.supabase && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
          const { data: gone } = await ctx.supabase.from("renders").select("title, kind").eq("id", id).not("deleted_at", "is", null).maybeSingle();
          if (gone) {
            return page(404, "In the <em>Trash</em>", `You deleted ${gone.title?.trim() && !/^Untitled( \w+)?$/.test(gone.title.trim()) ? `“${gone.title.trim()}”` : `this ${gone.kind === "data" ? "dashboard" : gone.kind === "design-system" ? "design system" : gone.kind || "render"}`}. It waits in the Trash for a while, so you can still restore it.`, "",
              `<a class="alt" href="/trash">Open the Trash</a>`,
              `<form method="post" action="/api/renders/${encodeURIComponent(id)}/restore"><button class="go" type="submit">Restore</button></form>`);
          }
        }
        const who = ctx.user && "email" in ctx.user && ctx.user.email ? ctx.user.email : null;
        const before = who ? `<p class="who">You're signed in as <b>${esc(who)}</b>.</p>` : "";
        const after = who ? `<form method="post" action="/api/auth/signout"><input type="hidden" name="back" value="${esc(url.pathname)}"><button class="alt" type="submit">Use another account</button></form>` : "";
        return page(404, "Can't open <em>this one</em>", "Either there's no render at this link, or it isn't yours. Renders are private to whoever made them for now, so a link someone sent you opens only for them.", before, after);
      }
      if (r.status >= 500) return page(r.status, "Something <em>broke</em>", "This render couldn't open just now. Try again in a moment.");
    }
    const out = new Headers();
    for (const [k, v] of Object.entries(r.headers)) if (v != null && !DROP.has(k.toLowerCase())) out.set(k, String(v));
    // Someone's renders are private: never kept by a shared cache, never shown again from the back button after sign-out.
    // A board picture (/thumbs/<hash>) is the same picture forever and the host says so; it stays private.
    if (!isViewer && !(url.pathname.startsWith("/thumbs/") && r.status === 200)) out.set("cache-control", "private, no-store");
    const empty = method === "HEAD" || r.status === 204 || r.status === 304;
    const sent = !empty && ctx.user ? await keyedFonts(request, url, ctx.user.id, r) : r.body;
    return new Response(empty ? null : r.more ? inTwo(new Uint8Array(sent), r.more) : new Uint8Array(sent), { status: r.status, headers: out });
  } catch (e) {
    if (e instanceof HostError && e.status === 503) return isApi ? Response.json({ error: e.message, again: true }, { status: 503 }) : page(503, "One <em>moment</em>", "OpenRender can't reach its storage just now. Try again in a moment.");
    console.error(e);
    if (isApi) return Response.json({ error: "something went wrong" }, { status: 500 });
    return page(500, "Something <em>broke</em>", "This render couldn't open just now. Try again in a moment.");
  }
}
