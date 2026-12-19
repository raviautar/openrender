import type { SupabaseClient } from "@supabase/supabase-js";

export function allow(
  storage: SupabaseClient["storage"] | null,
  opts: { what: string; who: string; secret?: string; max: number; windowMs: number; now?: number },
): Promise<boolean>;
export function sweepLimits(storage: SupabaseClient["storage"], opts?: { now?: number; until?: number }): Promise<number>;
export function ipOf(headers: Headers): string;
export function fromOwnPage(headers: Headers): boolean;
export function inTurns<T, R>(list: T[], atOnce: number, job: (item: T, i: number) => Promise<R>): Promise<R[]>;
