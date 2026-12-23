// Types for fresh.mjs (plain JavaScript so the tests run it in Node).

export function freshList<T extends { id: string }>(list: T[], fresh: T[], gone: Set<string>): T[];
export const LOOK_EVERY: number;
export const AFTER_CHANGE: number;
