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
  let error: { message: string } | null = null;
  if (code) ({ error } = await supabase.auth.exchangeCodeForSession(code));
  else if (tokenHash && type) ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type }));
  else error = { message: q.get("error_description") || "missing code" };
  if (error) return go(request, "/signin", { error: "That link didn't work or has expired. Get a new one below." });
  return go(request, next);
}
