import { createClient } from "@/lib/supabase/server";
import { isConfigured, siteUrl } from "@/lib/supabase/env";
import { go, notConfigured, safeNext } from "@/lib/supabase/auth";

// Sign in with Google, through Supabase. Off until a Google OAuth client is set up in the Supabase project and
// GOOGLE_SIGNIN=on is set here.
export async function GET(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (process.env.GOOGLE_SIGNIN !== "on") {
    return go(request, "/signin", { error: "Sign in with Google is coming soon. Use your email for now." });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteUrl(request)}/api/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) return go(request, "/signin", { error: "Google sign-in didn't start. Try again, or use your email." });
  return go(request, data.url);
}
