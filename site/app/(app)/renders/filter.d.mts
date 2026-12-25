// Types for filter.mjs (plain JavaScript so the tests run it in Node).

export type Sort = "recent" | "opened" | "made" | "name" | "oldest";
export type Changed = "any" | "today" | "week" | "month";
export type View = "grid" | "list";
export type Choice = { types: string[]; pinned: boolean; agent?: boolean; asks?: boolean; maker?: string | null; changed: Changed; sort: Sort; view: View | null };
type Item = { id: string; type: string; title: string; summary?: string; pinned?: boolean; updatedAt: string; createdAt?: string; openedAt?: string | null; card?: { maker?: string; by?: { name: string; at: string }; asks?: { n: number; thread: string; by: string; text?: string } } | null };
export function byAgent(r: Item): boolean;
export function asksYou(r: Item): boolean;
export function makerOf(r: Item): string | null;
export function makersOf(items: Item[]): string[];

export const KIND_LABEL: Record<string, string>;
export const SORTS: Record<Sort, string>;
export const CHANGED: Record<Changed, string>;
export const VIEWS: Record<View, string>;
export const FRESH: Choice;
export function kindLabel(type: string): string;
export function kindsOf(items: { type: string }[]): string[];
export function readChoice(text: string | null, oldSort?: string | null): Choice;
export function toggleType(types: string[], type: string): string[];
export function typesOn(choice: Choice, kinds: string[]): string[];
export function filtersOn(choice: Choice, kinds: string[]): number;
export function inWords(choice: Choice, kinds: string[]): string;
export function dayWord(iso: string, now?: number): string | null;
export function filterRenders<T extends Item>(items: T[], opts: { choice: Choice; q?: string; inside?: { has(id: string): boolean } | null; now?: number }): T[];
export function titled(r: { title?: string }): boolean;
export function sortRenders<T extends Item>(items: T[], sort: Sort): T[];
export function dayFirst<T extends { id: string }>(list: T[], hits: Map<string, { then?: boolean; named?: boolean }> | null | undefined): T[];
export function segments(text: string, marks: [number, number][]): { text: string; match: boolean }[];
export function hitLabel(hit: { kind: string; where: string }): string;
export function timeOf(r: { updatedAt: string; createdAt?: string; openedAt?: string | null }, sort: Sort): string | null;
export function dayHeading(iso: string, now?: number, utc?: boolean): string;
export function headingsOf<T extends { pinned?: boolean; updatedAt: string; createdAt?: string; openedAt?: string | null }>(items: T[], sort: Sort, now?: number, searching?: boolean, utc?: boolean): (string | null)[];
