import { startOAuth } from "@/lib/supabase/oauth";

// Sign in with GitHub (GET, ?next=). Back through /api/auth/callback.
export async function GET(request: Request) {
  return startOAuth(request, "github");
}
