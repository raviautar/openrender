// Types for fresh.mjs (plain JavaScript so the tests run it in Node).

export function freshList<T extends { id: string }>(list: T[], fresh: T[], gone: Set<string>): T[];
export function lookIn(quiet: number): number;
export const AFTER_CHANGE: number;
export type Held = Map<string, { updatedAt: string; openedAt?: string | null; at: number }>;
export function keepPlaces<T extends { id: string; updatedAt: string; openedAt?: string | null }>(fresh: T[], held: Held, slack?: number): T[];
export function newsOf<T extends { id: string; updatedAt: string; title: string }>(list: T[], next: T[], gone?: Set<string>): { added: number; changed: number; gone: number };
export const STILL_BELOW: number;
