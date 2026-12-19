// Who the session says this is, without waiting long for an answer. A session that ran out is refreshed at Supabase
// Auth, and the client keeps trying for half a minute when nobody answers: that is a page that hangs. After `wait` ms
// it counts as no answer (isAuthRetryableFetchError), which says nothing about the session: nobody is signed out for
// it. A refresh that comes in later isn't lost: the old cookie still gets the new session at the next request.

import { AuthRetryableFetchError } from "@supabase/supabase-js";

// How these clients ask. Everybody's refresh comes from the site's own servers, so Supabase Auth's limit for one address
// counts them together, and the client takes "too many" (429) for the end of the session. It is no answer either: the
// person stays signed in and the next request asks again.
export async function authFetch(url, opts) {
  const r = await fetch(url, opts);
  return r.status === 429 && /\/auth\/v1\/token\b/.test(String(url?.url || url)) ? new Response("{}", { status: 503, headers: { "content-type": "application/json" } }) : r;
}

export async function claimsSoon(supabase, wait = 8000) {
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done({ data: null, error: new AuthRetryableFetchError("no answer from Supabase Auth", 0) }), wait); });
  try { return await Promise.race([supabase.auth.getClaims(), late]); } finally { clearTimeout(timer); }
}
