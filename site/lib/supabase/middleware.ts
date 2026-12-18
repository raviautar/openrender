// Keeps the Supabase session fresh on every page request (site/proxy.ts runs it), and sends someone who isn't
// signed in from the signed-in area to /signin. The cookies stay readable by the page script on purpose: the
// nav checks for sb-*-auth-token to show Your renders.

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { AUTH_COOKIE, isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { FILE_PASS, PASS_HOURS, makePass, readPass } from "./file-pass.mjs";

// Pages that need a signed-in person. The API checks for itself and answers 401.
// A render's page only: its files answer for themselves (a board's frame has no session; see file-pass.mjs).
const SIGNED_IN = [/^\/renders(\/|$)/, /^\/trash(\/|$)/, /^\/connect(\/|$)/, /^\/account(\/|$)/, /^\/a\/[^/]+\/?$/];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!isConfigured()) return response;
  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers || {})) response.headers.set(k, v as string);
      },
    },
  });
  // getClaims checks the token (and refreshes it when it ran out); nothing may run between this and the return.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const p = request.nextUrl.pathname;
  if (!signedIn && SIGNED_IN.some((re) => re.test(p))) {
    const to = request.nextUrl.clone();
    to.pathname = "/signin";
    to.search = `?next=${encodeURIComponent(p + request.nextUrl.search)}`;
    // Had a session that ran out (or was signed out elsewhere): say so instead of a silent bounce. Only this site's
    // own session cookie counts, not a sign-in's leftover code verifier or another app's cookie on the same host.
    if (request.cookies.getAll().some((c) => c.name === AUTH_COOKIE || c.name.startsWith(`${AUTH_COOKIE}.`))) {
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
    if (have) response.cookies.set(FILE_PASS, "", { path: "/a/", maxAge: 0, httpOnly: true, secure: true, sameSite: "none" });
    return;
  }
  if (!secret) return;
  const pass = have ? await readPass(secret, have) : null;
  if (pass && pass.userId === userId && pass.exp * 1000 - Date.now() > (PASS_HOURS / 2) * 3600 * 1000) return;
  const value = await makePass(secret, userId);
  if (value) response.cookies.set(FILE_PASS, value, { path: "/a/", maxAge: PASS_HOURS * 3600, httpOnly: true, secure: true, sameSite: "none" });
}

export const proxy = updateSession;
