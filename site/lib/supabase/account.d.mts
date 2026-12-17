// Types for account.mjs (plain JavaScript so the tests run it in Node).

import type { SupabaseClient } from "@supabase/supabase-js";

export function deleteAccount(admin: SupabaseClient, userId: string): Promise<{ files: number }>;
