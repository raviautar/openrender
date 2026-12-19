import type { AuthRetryableFetchError, SupabaseClient } from "@supabase/supabase-js";

export function claimsSoon(supabase: Pick<SupabaseClient, "auth">, wait?: number): ReturnType<SupabaseClient["auth"]["getClaims"]> | Promise<{ data: null; error: AuthRetryableFetchError }>;
export function authFetch(url: RequestInfo | URL, opts?: RequestInit): Promise<Response>;
