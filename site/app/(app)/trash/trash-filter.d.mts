// Types for trash-filter.mjs (plain JavaScript so the tests run it in Node).

type Item = { type: string; title?: string };
export function kindsOf(items: { type: string }[]): string[];
export function kindLabel(type: string): string;
export function toggleKind(types: string[], t: string): string[];
export function kindsOn(types: string[], items: { type: string }[]): string[];
export function filterTrash<T extends Item>(items: T[], opts?: { q?: string; types?: string[] }): T[];
export function nothingLine(items: Item[], opts?: { q?: string; types?: string[] }): string;
