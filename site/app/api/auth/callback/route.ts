import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/env";
import { go, notConfigured, safeNext } from "@/lib/supabase/auth";

// Where email links and Google send people back: ?code= (PKCE) or ?token_hash=&type= (email templates), then next.
export async function GET(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const q = new URL(request.url).searchParams;
  const next = safeNext(q.get("next"));
  const supabase = await createClient();
  const code = q.get("code");
  const tokenHash = q.get("token_hash");
  const type = q.get("type") as EmailOtpType | null;
  // Google or GitHub said no (the person cancelled, say): back to the card, not "link expired".
  if (q.get("error") && !code && !tokenHash) {
    console.error("auth: provider came back with", q.get("error"));
    return go(request, "/signin", { error: "failed", next });
  }
  let error: { message: string } | null = null;
  if (code) ({ error } = await supabase.auth.exchangeCodeForSession(code));
  else if (tokenHash && type) ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type }));
  else error = { message: "missing code" };
  if (error) {
    console.error("auth: callback", error.message);
    // Google or GitHub that didn't finish (a lost code verifier, a code used twice) isn't an expired email link,
    // and it never falls back to whatever session this browser already has.
    if (q.get("via") === "oauth") return go(request, "/signin", { error: "failed", next });
    // An email link opened twice (or fetched ahead by a mail app) while this browser is already signed in: go on.
    const { data } = await supabase.auth.getUser();
    if (data.user) return go(request, next);
    return go(request, "/signin", { error: "link_expired", next });
  }
  return go(request, next);
}
