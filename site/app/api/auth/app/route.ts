import { startOAuth, type Provider } from "@/lib/supabase/oauth";
import { isChallenge } from "@/lib/supabase/app-ticket.mjs";
import { go } from "@/lib/supabase/auth";

// The phone app's Google or GitHub sign-in, opened in the phone's own browser (GET ?provider=&c=<challenge>). It ends
// at /app-signin, which hands the session to the app (lib/supabase/app-ticket.mjs says how).
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const provider = q.get("provider");
  const c = q.get("c");
  if ((provider !== "google" && provider !== "github") || !isChallenge(c)) return go(request, "/signin", { error: "failed" });
  return startOAuth(request, provider as Provider, { next: `/app-signin?c=${c}` });
}
