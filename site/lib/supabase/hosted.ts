// The hosted OpenRender (host.mjs) behind Next route handlers: one host per server instance, acting as the person
// whose cookies came with the request.

import "server-only";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { createHost, type HostBrowser, type HostUser } from "./host.mjs";
import { createClient } from "./server";
import { isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { personForToken, tokenOf } from "./agent.mjs";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { FILE_PASS, PASS_PATH, readPass } from "./file-pass.mjs";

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
        const exe: string = await chromium.executablePath();
        await probe(exe);
        return exe;
      })().catch((e) => { ready = null; throw e; })),
    };
  }
  const local = process.env.OPENRENDER_BROWSER?.trim();
  return local ? { path: local, ready: async () => local } : null;
}

// Once per instance, when the browser is unpacked: a tiny picture with no page server involved, so the log tells a
// browser that can't paint from a page that hangs it.
async function probe(exe: string) {
  const env = `arch ${process.arch}, ${Math.round(os.totalmem() / 2 ** 20)} MB, libs ${fs.existsSync("/tmp/al2023/lib") ? "unpacked" : "missing"}`;
  const [plain] = await tryBrowser(exe, { plain: [...JSON.parse(process.env.OPENRENDER_BROWSER_ARGS || "[]"), "--headless", "--disable-gpu"] });
  console.log(`openrender: browser probe (${env}). ${plain}.`);
}

// Runs the browser once per variant (its flags, then a tiny picture of a data: page) and says how each went.
function tryBrowser(exe: string, variants: Record<string, string[]>, { picture = true, ms = 20000 } = {}): Promise<string[]> {
  return Promise.all(Object.entries(variants).map(([label, flags]) => new Promise<string>((resolve) => {
    const out = `/tmp/or-probe-${label}.png`;
    fs.rmSync(out, { force: true });
    const since = Date.now();
    const args = picture
      ? [...flags, "--no-first-run", `--user-data-dir=/tmp/or-probe-profile-${label}`, "--window-size=200,100", `--screenshot=${out}`, "data:text/html,<p>probe</p>"]
      : flags;
    let said = "";
    const p = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => { try { p.kill("SIGKILL"); } catch {} }, ms);
    p.stdout.on("data", (d) => { said = (said + d).slice(-3000); });
    p.stderr.on("data", (d) => { said = (said + d).slice(-3000); });
    const done = (how: string) => {
      clearTimeout(timer);
      const size = fs.existsSync(out) ? fs.statSync(out).size : 0;
      resolve(`${label}: ${picture ? (size ? `picture ${size} B, ` : "no picture, ") : ""}${how} after ${((Date.now() - since) / 1000).toFixed(1)} s; said: ${said.trim().split("\n").slice(-12).join(" | ").slice(-1200)}`);
    };
    p.on("error", (e) => done(`could not start (${e.message})`));
    p.on("exit", (code, signal) => done(signal ? `signal ${signal}` : `exit ${code}`));
  })));
}

// Preview deployments only: GET /api/browser/probe tries the browser a few ways and says how each went.
export async function probeVariants(): Promise<Response> {
  if (process.env.VERCEL_ENV !== "preview") return new Response("not found", { status: 404 });
  const b = hostBrowser();
  if (!b) return new Response("no browser here", { status: 500 });
  const exe = String(await b.ready());
  const ours = JSON.parse(process.env.OPENRENDER_BROWSER_ARGS || "[]") as string[];
  const lines = [
    `arch ${process.arch}, ${Math.round(os.totalmem() / 2 ** 20)} MB, cpus ${os.cpus().length}`,
    ...(await tryBrowser(exe, { version: ["--version"] }, { picture: false, ms: 10000 })),
  ];
  // Over the DevTools protocol, the way puppeteer drives it.
  const since = Date.now();
  let said = "";
  try {
    const { openCdp } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot(), "lib", "cdp.mjs")).href);
    const b = openCdp(exe, [...ours, "--headless", "--disable-gpu", "--no-first-run", "--user-data-dir=/tmp/or-probe-profile-cdp"], { onStderr: (d: string) => { said = (said + d).slice(-2000); } });
    const work = (async () => {
      const { sessionId } = await b.page(300, 120, 2);
      await b.load(sessionId, "data:text/html,<p style='font:40px serif'>probe</p>");
      const shot = await b.send("Page.captureScreenshot", { format: "png" }, sessionId);
      const pdf = await b.send("Page.printToPDF", { printBackground: true }, sessionId);
      return `cdp: png ${Buffer.from(shot.data, "base64").length} B, pdf ${Buffer.from(pdf.data, "base64").length} B after ${((Date.now() - since) / 1000).toFixed(1)} s`;
    })();
    lines.push(await Promise.race([work, new Promise<string>((resolve) => setTimeout(() => resolve(`cdp: no answer after 25 s; said: ${said.trim().split("\n").slice(-8).join(" | ")}`), 25000))]));
    b.close();
  } catch (e) {
    lines.push(`cdp: failed after ${((Date.now() - since) / 1000).toFixed(1)} s: ${(e as Error).message}; said: ${said.trim().split("\n").slice(-8).join(" | ")}`);
  }
  // The command line way, one at a time (the instance has one CPU).
  for (const [label, flags] of Object.entries({
    ours: [...ours, "--headless", "--disable-gpu"],
    single: [...ours, "--headless", "--disable-gpu", "--single-process"],
    stages: [...ours, "--headless", "--disable-gpu", "--run-all-compositor-stages-before-draw"],
  })) lines.push(...(await tryBrowser(exe, { [label]: flags }, { ms: 15000 })));
  return new Response(lines.join("\n\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

// Exports are offered wherever a browser runs them: on Vercel, the browser function.
const offersExport = () => process.env.OPENRENDER_BROWSER !== "none" && (!!process.env.VERCEL || !!process.env.OPENRENDER_BROWSER?.trim());

export function theHost(): Host {
  return (host ||= createHost({ repoRoot: repoRoot(), browser: hostBrowser(), offersExport: offersExport() }));
}

type Person = { supabase: SupabaseClient; user: HostUser & { email: string | null } } | { supabase: null; user: null };

// The signed-in person and a client acting as them; nobody when Supabase isn't set up or the session is gone. A
// request with an Authorization header acts as its agent token's person (Bearer ort_...) or as nobody.
export async function personAndClient(request?: Request): Promise<Person> {
  if (!isConfigured()) return { supabase: null, user: null };
  // With an Authorization header only the bearer counts, never the cookie: a bad or revoked token is nobody.
  if (request?.headers.has("authorization")) {
    const token = tokenOf(request.headers);
    if (!token) return { supabase: null, user: null };
    return (await personForToken(supabaseUrl(), supabaseAnonKey(), token)) as Person;
  }
  // getClaims checks the session's token against the project's signing keys here, without a trip to Supabase Auth on
  // every request (a design's page makes dozens). Row level security checks the same token for every read and write.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return { supabase: null, user: null };
  const email = typeof c.email === "string" ? c.email : null;
  const meta = (c.user_metadata || {}) as Record<string, unknown>;
  return { supabase, user: { id: c.sub, email, name: (typeof meta.name === "string" && meta.name) || email || "You" } };
}

const DROP = new Set(["content-length", "connection", "transfer-encoding", "keep-alive"]);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// A plain page for a render that isn't there (or isn't yours) and for errors, in the site's colours.
function page(status: number, title: string, line: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title.replace(/<[^>]+>/g, ""))} · OpenRender</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6fd;color:#121a33;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:440px;margin:24px;padding:40px 36px;background:#fff;border:1px solid #e3e9f5;border-radius:18px;text-align:center}
h1{font:400 38px/1.05 "Iowan Old Style",Georgia,serif;letter-spacing:-.03em;margin:0 0 10px}h1 em{color:#3d6df2}
p{margin:0 0 24px;color:#55617d}a{display:inline-block;padding:10px 18px;border-radius:999px;background:#121a33;color:#fff;text-decoration:none;font-weight:600}
a:focus-visible{outline:2px solid #3d6df2;outline-offset:2px}</style></head>
<body><main><h1>${title}</h1><p>${esc(line)}</p><a href="/renders">Go to your renders</a></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// The person a file pass stands for, for a GET of a render's files they own, acting through a service client (the
// owner is checked here, since that client is not held back by row level security); nobody otherwise.
let service: SupabaseClient | null = null;
async function personForPass(request: Request, url: URL): Promise<Person> {
  const nobody = { supabase: null, user: null } as const;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !isConfigured() || (request.method !== "GET" && request.method !== "HEAD")) return nobody;
  const m = PASS_PATH.exec(url.pathname);
  if (!m) return nobody;
  const value = new RegExp(`(?:^|;\\s*)${FILE_PASS}=([^;]+)`).exec(request.headers.get("cookie") || "")?.[1];
  const pass = await readPass(secret, value ? decodeURIComponent(value) : undefined);
  if (!pass) return nobody;
  service ||= createServiceClient(supabaseUrl(), secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await service.from("renders").select("owner_id").eq("id", decodeURIComponent(m[1])).is("deleted_at", null).maybeSingle();
  if (!data || data.owner_id !== pass.userId) return nobody;
  return { supabase: service, user: { id: pass.userId, email: null, name: "You" } };
}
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
    const r = await theHost().handle({ method, url: request.url, headers, body }, ctx);
    // Board pictures queued by this request are taken after the response and kept for every instance.
    if (ctx.user && /\/(thumbs|export)(\/|$)|^\/api\/artifacts\/?$/.test(url.pathname)) after(() => theHost().settle(ctx.supabase, ctx.user));
    if (!isApi && !isViewer) {
      if (r.status === 401) return Response.redirect(new URL(`/signin?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
      if (r.status === 404 && /^\/a\/[^/]+\/?$/.test(url.pathname)) return page(404, "Not <em>here</em>", "There's no render at this link, or it belongs to someone else.");
      if (r.status >= 500) return page(r.status, "Something <em>broke</em>", "This render couldn't open just now. Try again in a moment.");
    }
    const out = new Headers();
    for (const [k, v] of Object.entries(r.headers)) if (v != null && !DROP.has(k.toLowerCase())) out.set(k, String(v));
    // Someone's renders are private: never kept by a shared cache, never shown again from the back button after sign-out.
    // A board picture (/thumbs/<hash>) is the same picture forever and the host says so; it stays private.
    if (!isViewer && !(url.pathname.startsWith("/thumbs/") && r.status === 200)) out.set("cache-control", "private, no-store");
    const empty = method === "HEAD" || r.status === 204 || r.status === 304;
    return new Response(empty ? null : new Uint8Array(r.body), { status: r.status, headers: out });
  } catch (e) {
    console.error(e);
    if (isApi) return Response.json({ error: "something went wrong" }, { status: 500 });
    return page(500, "Something <em>broke</em>", "This render couldn't open just now. Try again in a moment.");
  }
}
