// Keeps the Supabase session fresh on every page request (site/proxy.ts runs it), and sends someone who isn't
// signed in from the signed-in area to /signin. The cookies stay readable by the page script on purpose: the
// nav checks for sb-*-auth-token to show Your renders.

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { calmAuth, claimsSoon } from "./claims.mjs";
import { NO_ANSWER } from "./no-answer.mjs";
import { AUTH_COOKIE, isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { FILE_PASS, PASS_BLOB, PASS_HOURS, PASS_PATH, makePass, readPass } from "./file-pass.mjs";

// Pages that need a signed-in person. The API checks for itself and answers 401.
// A render's page only: its files answer for themselves (a board's frame has no session; see file-pass.mjs).
const SIGNED_IN = [/^\/renders(\/|$)/, /^\/trash(\/|$)/, /^\/connect(\/|$)/, /^\/account(\/|$)/, /^\/a\/[^/]+\/?$/];
// A person's own files and pictures, which no public page shows.
const OWN = /^\/(a|thumbs|_blob|%5Fblob)\//i;
const isSession = (name: string) => name === AUTH_COOKIE || name.startsWith(`${AUTH_COOKIE}.`);

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!isConfigured()) return response;
  const calm = calmAuth();
  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    global: { fetch: calm.fetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        if (calm.limited) return;
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers || {})) response.headers.set(k, v as string);
      },
    },
  });
  // getClaims checks the token (and refreshes it when it ran out); nothing may run between this and the return.
  const { data, error } = await claimsSoon(supabase);
  const signedIn = Boolean(data?.claims?.sub);
  const p = request.nextUrl.pathname;
  // No answer from Supabase says nothing about the session: the browser keeps its cookies, and what needs the session
  // says so now instead of asking again. A public page is drawn as for a visitor.
  if (!signedIn && isAuthRetryableFetchError(error)) {
    const headers = { "retry-after": "5", "cache-control": "no-store" };
    if (p.startsWith("/api/")) return NextResponse.json({ error: NO_ANSWER, again: true }, { status: 503, headers });
    if (OWN.test(p) || SIGNED_IN.some((re) => re.test(p))) {
      return new NextResponse("OpenRender can't reach its sign-in just now. Your renders are safe. Reload in a moment.", { status: 503, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
    }
    for (const c of request.cookies.getAll()) if (isSession(c.name)) request.cookies.delete(c.name);
    return NextResponse.next({ request });
  }
  if (!signedIn && SIGNED_IN.some((re) => re.test(p))) {
    const to = request.nextUrl.clone();
    to.pathname = "/signin";
    to.search = `?next=${encodeURIComponent(p + request.nextUrl.search)}`;
    // Had a session that ran out (or was signed out elsewhere): say so instead of a silent bounce. Only this site's
    // own session cookie counts, not a sign-in's leftover code verifier or another app's cookie on the same host.
    if (request.cookies.getAll().some((c) => isSession(c.name))) {
      to.searchParams.set("error", "session_ended");
    }
    const r = NextResponse.redirect(to);
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    return r;
  }
  // Signed-in pages are never cached: Back after sign-out must not show them.
  if (SIGNED_IN.some((re) => re.test(p))) response.headers.set("cache-control", "private, no-store");
  await keepFilePass(request, response, signedIn ? String(data?.claims?.sub) : null);
  return response;
}

// The file pass follows the session: made (or renewed when half used) while signed in, gone once signed out.
async function keepFilePass(request: NextRequest, response: NextResponse, userId: string | null) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const have = request.cookies.get(FILE_PASS)?.value;
  if (!userId) {
    // A board's frame never sends the session, so its requests don't say the person signed out.
    const p = request.nextUrl.pathname;
    if (have && !PASS_PATH.test(p) && !PASS_BLOB.test(p)) response.cookies.set(FILE_PASS, "", { path: "/", maxAge: 0, httpOnly: true, secure: true, sameSite: "none" });
    return;
  }
  if (!secret) return;
  const pass = have ? await readPass(secret, have) : null;
  if (pass && pass.userId === userId && pass.exp * 1000 - Date.now() > (PASS_HOURS / 2) * 3600 * 1000) return;
  const value = await makePass(secret, userId);
  if (value) response.cookies.set(FILE_PASS, value, { path: "/", maxAge: PASS_HOURS * 3600, httpOnly: true, secure: true, sameSite: "none" });
}

export const proxy = updateSession;
