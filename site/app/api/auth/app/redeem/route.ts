import { createClient } from "@/lib/supabase/server";
import { openTicket } from "@/lib/supabase/app-ticket.mjs";
import { go } from "@/lib/supabase/auth";

// The phone app opens this in its own web view with the ticket from /app-signin and the verifier only it holds
// (GET ?ticket=&v=): the session lands in the app's web view, then Your renders, where the app takes its token.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const tokenHash = secret ? openTicket(q.get("ticket"), q.get("v"), secret) : null;
  if (!tokenHash) return go(request, "/signin", { error: "failed" });
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) {
    console.error("auth: app sign-in redeem", error.message);
    return go(request, "/signin", { error: "failed" });
  }
  return go(request, "/renders");
}
