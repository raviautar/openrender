import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/env";
import { go } from "@/lib/supabase/auth";

// Signs out this browser and lands on the sign-in card, which says so.
export async function POST(request: Request) {
  if (isConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  // Back after signing out must not show a private page from the browser's cache.
  const res = go(request, "/signin", { signedout: "1" });
  res.headers.set("Clear-Site-Data", '"cache"');
  return res;
}
