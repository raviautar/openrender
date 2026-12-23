// Types for picks.mjs (plain JavaScript so the tests run it in Node).

export type Batch<T, V = unknown> = { done: { item: T; value: V }[]; failed: { item: T; error: unknown }[] };
export function pickToggle(picked: string[], id: string): string[];
export function pickRange(picked: string[], order: string[], anchor: string | null, id: string): string[];
export function eachOf<T, V>(items: T[], fn: (item: T) => Promise<V>, at?: number): Promise<Batch<T, V>>;
export function many(n: number, one?: string, more?: string): string;
export function postFor(id: string, what: "delete" | "restore" | "purge", fetchIt?: typeof fetch, body?: object | null): Promise<Record<string, unknown>>;
export function said(verb: string, r: Batch<unknown>, tail?: string): { text: string; error: boolean };
export function afterGood(asked: { id: string; title?: string }[], now: string[] | null, answers: Batch<unknown>, opts?: { all?: boolean }): { text: string; error: boolean };
