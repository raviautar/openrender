import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/env";
import { allow, fromOwnPage, ipOf } from "@/lib/supabase/limits.mjs";
import { serviceClient } from "@/lib/supabase/service";
import { form, go, notConfigured, safeNext } from "@/lib/supabase/auth";
import { appCodesOn } from "@/lib/supabase/app-code.mjs";

const MINUTES = 60 * 1000;

// A sign-in by the code that goes with an emailed link, typed where the link can't sign in: the app on a phone's home
// screen, whose link opens in the phone's browser. The code is the one the browser shows after the link (app/app-code),
// or the one in the mail when its template carries it ({{ .Token }}). Form fields: email, code, next?
export async function POST(request: Request) {
  if (!appCodesOn()) return new Response("Not found", { status: 404 });
  if (!isConfigured()) return notConfigured(request, "/signin");
  const f = await form(request);
  const next = safeNext(f.next);
  const back = f.next ? next : undefined;
  const email = (f.email || "").trim(), code = (f.code || "").replace(/\s+/g, "");
  if (!fromOwnPage(request.headers)) return go(request, "/signin", { error: "failed" });
  if (!email || !/^\d{6,10}$/.test(code)) return go(request, "/signin", { error: "bad_code", sent: "1", next: back });
  // A code is six digits: only so many tries per address and connection, besides Supabase's own limits.
  const admin = serviceClient(), secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ok = await allow(admin?.storage ?? null, { what: "code-ip", who: ipOf(request.headers), secret, max: 10, windowMs: 15 * MINUTES })
    && await allow(admin?.storage ?? null, { what: "code-email", who: email.toLowerCase(), secret, max: 8, windowMs: 15 * MINUTES });
  if (!ok) return go(request, "/signin", { error: "rate_limited", sent: "1", next: back });
  const supabase = await createClient();
  let { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) ({ error } = await supabase.auth.verifyOtp({ email, token: code, type: "magiclink" }));
  if (error) {
    console.error("auth: code", error.message);
    return go(request, "/signin", { error: "bad_code", sent: "1", next: back });
  }
  return go(request, next);
}
