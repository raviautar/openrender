// Types for agent.mjs.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { createHost, HostUser } from "./host.mjs";

export const MAX_BATCH: number;
export const NO_ANSWER: string;
export const TOKEN_RE: RegExp;
export function newToken(): { token: string; hash: string; prefix: string };
export function hashToken(token: string): string;
export function tokenOf(headers: Headers | Record<string, string | undefined>): string | null;
export type Agent = { name: string | null; session: string };
export function personForToken(url: string, anonKey: string, token: string, opts?: { service?: SupabaseClient | null }): Promise<
  { supabase: SupabaseClient; user: HostUser & { email: string | null }; agent: Agent } | { supabase: null; user: null; agent?: undefined }
>;
export function notHere(name: string): string;
export function madeIn(ctx: { agent?: { session?: string | null } | null; mcpSession?: string | null } | null): string;
export function createMcp(opts: { host: ReturnType<typeof createHost>; repoRoot: string; siteUrl: string; now?: () => number }): {
  handle(body: unknown, ctx: { supabase: SupabaseClient | null; user: HostUser | null; agent?: Agent; mcpSession?: string | null }): Promise<{ status: number; json: unknown }>;
};
