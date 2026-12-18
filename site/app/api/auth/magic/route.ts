import { createClient } from "@/lib/supabase/server";
import { isConfigured, authOrigin } from "@/lib/supabase/env";
import { codeOf, form, go, notConfigured, safeNext } from "@/lib/supabase/auth";

// A sign-in link by email (makes the account if there isn't one). Form fields: email, next?
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const f = await form(request);
  const next = safeNext(f.next);
  const email = (f.email || "").trim();
  if (!email) return go(request, "/signin", { error: "missing_fields", next: f.next });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${authOrigin(request)}/api/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: true },
  });
  if (error) return go(request, "/signin", { error: codeOf(error.message), next: f.next });
  // The card keeps where the person was going, so "Send another" sends a link back there too.
  return go(request, "/signin", { sent: "1", next: f.next ? next : undefined });
}
