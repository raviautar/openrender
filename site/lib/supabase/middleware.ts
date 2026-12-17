// Keeps the Supabase session fresh on every page request (site/proxy.ts runs it), and sends someone who isn't
// signed in from the signed-in area to /signin. The cookies stay readable by the page script on purpose: the
// nav checks for sb-*-auth-token to show Your renders.

import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isConfigured, supabaseAnonKey, supabaseUrl } from "./env";

// Pages that need a signed-in person. The API checks for itself and answers 401.
const SIGNED_IN = [/^\/renders(\/|$)/, /^\/connect(\/|$)/, /^\/account(\/|$)/, /^\/a\//];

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
    // Had a session that ran out (or was signed out elsewhere): say so instead of a silent bounce.
    if (request.cookies.getAll().some((c) => /^sb-.+-auth-token/.test(c.name))) {
      to.searchParams.set("error", "session_ended");
    }
    const r = NextResponse.redirect(to);
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    return r;
  }
  // Signed-in pages are never cached: Back after sign-out must not show them.
  if (SIGNED_IN.some((re) => re.test(p))) response.headers.set("cache-control", "private, no-store");
  return response;
}

export const proxy = updateSession;
