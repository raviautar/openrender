import { createClient } from "@/lib/supabase/server";
import { isConfigured, authOrigin } from "@/lib/supabase/env";
import { allow, fromOwnPage, ipOf } from "@/lib/supabase/limits.mjs";
import { serviceClient } from "@/lib/supabase/service";
import { codeOf, form, go, notConfigured, safeNext } from "@/lib/supabase/auth";
import { appCodesOn } from "@/lib/supabase/app-code.mjs";

const MINUTES = 60 * 1000;

// A sign-in link by email (makes the account if there isn't one). Form fields: email, next?, app? (1: from the app on a
// phone's home screen)
// Only from the card on this site, and only so many per connection and per address: the mail quota is one for everyone.
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const f = await form(request);
  const next = safeNext(f.next);
  const back = f.next ? next : undefined;   // only a checked path goes back into the address
  const email = (f.email || "").trim();
  if (!email) return go(request, "/signin", { error: "missing_fields", next: back });
  if (!fromOwnPage(request.headers)) return go(request, "/signin", { error: "failed" });
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return go(request, "/signin", { error: "bad_email", next: back });
  const admin = serviceClient(), secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ok = await allow(admin?.storage ?? null, { what: "link-ip", who: ipOf(request.headers), secret, max: 8, windowMs: 15 * MINUTES })
    && await allow(admin?.storage ?? null, { what: "link-email", who: email.toLowerCase(), secret, max: 6, windowMs: 60 * MINUTES });
  if (!ok) return go(request, "/signin", { error: "rate_limited", next: back });
  // Asked from the app on a phone's home screen (app=1): its link opens in the phone's browser, which can't sign the app
  // in, so the link ends on a page with a code to type in the app (app/app-code). Only while codes are on (app-code.mjs).
  const app = f.app === "1" && appCodesOn();
  const land = app ? `/app-code?next=${encodeURIComponent(next)}` : next;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${authOrigin(request)}/api/auth/callback?next=${encodeURIComponent(land)}`, shouldCreateUser: true },
  });
  if (error) return go(request, "/signin", { error: codeOf(error.message), next: back });
  // The card keeps where the person was going, so "Send another" sends a link back there too.
  return go(request, "/signin", { sent: "1", next: back, ...(app ? { app: "1" } : {}) });
}
