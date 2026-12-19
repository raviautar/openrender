// Who the session says this is, without waiting long for an answer. A session that ran out is refreshed at Supabase
// Auth, and the client keeps trying for half a minute when nobody answers: that is a page that hangs. After `wait` ms
// it counts as no answer (isAuthRetryableFetchError), which says nothing about the session: nobody is signed out for
// it. A refresh that comes in later isn't lost: the old cookie still gets the new session at the next request.

import { AuthRetryableFetchError } from "@supabase/supabase-js";

export async function claimsSoon(supabase, wait = 8000) {
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done({ data: null, error: new AuthRetryableFetchError("no answer from Supabase Auth", 0) }), wait); });
  try { return await Promise.race([supabase.auth.getClaims(), late]); } finally { clearTimeout(timer); }
}
