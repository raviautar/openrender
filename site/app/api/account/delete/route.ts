import "server-only";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isConfigured, supabaseUrl } from "@/lib/supabase/env";
import { go, notConfigured } from "@/lib/supabase/auth";
import { deleteAccount } from "@/lib/supabase/account.mjs";
import { theHost } from "@/lib/supabase/hosted";

// Delete account, from the confirm page: the signed-in person's files, renders, tokens and auth user, then sign
// out and land on home. Only the cookie session counts here; an agent token can't delete an account.
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/account/delete");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return go(request, "/signin", { next: "/account/delete" });

  const form = await request.formData().catch(() => null);
  if (form?.get("confirm") !== "delete") return go(request, "/account/delete");

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error("account: SUPABASE_SERVICE_ROLE_KEY is not set");
    return go(request, "/account/delete", { error: "failed" });
  }
  try {
    const admin = createAdmin(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
    await deleteAccount(admin, user.id);
  } catch (e) {
    console.error("account: delete failed:", (e as Error).message);
    return go(request, "/account/delete", { error: "failed" });
  }
  await theHost().forget(user.id).catch(() => {});
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  return go(request, "/", { account: "deleted" });
}
