import { createClient } from "@/lib/supabase/server";
import { isConfigured, siteUrl } from "@/lib/supabase/env";
import { form, go, notConfigured, plain, safeNext } from "@/lib/supabase/auth";

// A new account with email and password. Form fields: email, password, next?
// With email confirmation off (supabase/config.toml), they're signed in at once; with it on, they get a link.
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signup");
  const f = await form(request);
  const next = safeNext(f.next);
  const email = (f.email || "").trim();
  if (!email || !f.password) return go(request, "/signup", { error: "Fill in your email and a password.", next: f.next });
  if (f.password.length < 8) return go(request, "/signup", { error: "Pick a password of at least 8 characters.", next: f.next });
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: f.password,
    options: { emailRedirectTo: `${siteUrl(request)}/api/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return go(request, "/signup", { error: plain(error.message), next: f.next });
  // An email that already has an account comes back with no identities and no session.
  if (!data.session && data.user && (data.user.identities?.length ?? 0) === 0) {
    return go(request, "/signup", { error: "There's already an account with that email. Sign in instead.", next: f.next });
  }
  if (!data.session) return go(request, "/signin", { sent: "1" });
  return go(request, next);
}
