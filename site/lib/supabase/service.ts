// The service-role client: row level security doesn't hold it back, so only for what no person's own client can do (the
// sign-in limits, the daily Trash job). null where the key isn't set.

import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isConfigured, supabaseUrl } from "./env";

let client: SupabaseClient | null = null;
export function serviceClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !isConfigured()) return null;
  return (client ||= createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } }));
}
