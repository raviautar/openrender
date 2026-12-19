import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/env";
import { form, go, safeNext } from "@/lib/supabase/auth";
import { FILE_PASS } from "@/lib/supabase/file-pass.mjs";

// Signs out this browser and lands on the sign-in card, which says so.
export async function POST(request: Request) {
  if (isConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  // "Use another account" (on a render this account can't open) sends "back": signing in again lands on that render.
  const f = await form(request);
  const next = f.back ? safeNext(f.back) : undefined;
  // Back after signing out must not show a private page from the browser's cache.
  const res = go(request, "/signin", { signedout: "1", next });
  res.headers.set("Clear-Site-Data", '"cache"');
  // The boards' file pass goes with the session.
  // (/a/ is where an older one was set).
  for (const at of ["/", "/a/"]) res.headers.append("Set-Cookie", `${FILE_PASS}=; Path=${at}; Max-Age=0; HttpOnly; Secure; SameSite=None`);
  return res;
}
