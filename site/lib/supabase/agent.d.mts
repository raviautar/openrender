// Types for agent.mjs.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { createHost, HostUser } from "./host.mjs";

export const MAX_BATCH: number;
export const NO_ANSWER: string;
export const TOKEN_RE: RegExp;
export function newToken(): { token: string; hash: string; prefix: string };
export function hashToken(token: string): string;
export function tokenOf(headers: Headers | Record<string, string | undefined>): string | null;
export function personForToken(url: string, anonKey: string, token: string): Promise<
  { supabase: SupabaseClient; user: HostUser & { email: string | null } } | { supabase: null; user: null }
>;
export function createMcp(opts: { host: ReturnType<typeof createHost>; repoRoot: string; siteUrl: string }): {
  handle(body: unknown, ctx: { supabase: SupabaseClient | null; user: HostUser | null }): Promise<{ status: number; json: unknown }>;
};
