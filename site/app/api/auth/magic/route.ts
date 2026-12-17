import { createClient } from "@/lib/supabase/server";
import { isConfigured, siteUrl } from "@/lib/supabase/env";
import { form, go, notConfigured, plain, safeNext } from "@/lib/supabase/auth";

// A sign-in link by email (makes the account if there isn't one). Form fields: email, next?
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const f = await form(request);
  const next = safeNext(f.next);
  const email = (f.email || "").trim();
  if (!email) return go(request, "/signin", { error: "Fill in your email.", next: f.next });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${siteUrl(request)}/api/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: true },
  });
  if (error) return go(request, "/signin", { error: plain(error.message), next: f.next });
  return go(request, "/signin", { sent: "1" });
}
