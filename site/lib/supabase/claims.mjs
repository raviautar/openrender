// Who the session says this is, without waiting long for an answer. A session that ran out is refreshed at Supabase
// Auth, and the client keeps trying for half a minute when nobody answers: that is a page that hangs. After `wait` ms
// it counts as no answer (isAuthRetryableFetchError), which says nothing about the session: nobody is signed out for
// it. A refresh that comes in later isn't lost: the old cookie still gets the new session at the next request.

import { AuthRetryableFetchError } from "@supabase/supabase-js";

// How a request's client asks, and whether its cookies may change. Everybody's refresh comes from the site's own
// servers, so Supabase Auth's limit for one address counts them together, and the client takes "too many" (429) for the
// end of the session and drops it. It says nothing about the session: while limited, what the client wants to write into
// the cookies is left out (claimsSoon says it as no answer), and the next request asks again.
export function calmAuth() {
  const calm = { limited: false, fetch: async (url, opts) => {
    const r = await fetch(url, opts);
    if (r.status === 429 && /\/auth\/v1\/token\?.*grant_type=refresh_token/.test(String(url?.url || url))) calm.limited = true;
    return r;
  } };
  return calm;
}

export async function claimsSoon(supabase, wait = 8000) {
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done({ data: null, error: new AuthRetryableFetchError("no answer from Supabase Auth", 0) }), wait); });
  try {
    const r = await Promise.race([supabase.auth.getClaims(), late]);
    return r.error?.status === 429 ? { data: null, error: new AuthRetryableFetchError(r.error.message, 429) } : r;
  } finally { clearTimeout(timer); }
}
