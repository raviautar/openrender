// Types for search-on.mjs (plain JavaScript so the tests run it in Node).

export const MORE_ROUNDS: number;
export function searchOn<T extends { unread?: number }>(get: () => Promise<T>, show: (answer: T & { stuck?: boolean }) => void, gone?: () => boolean): Promise<void>;
export const INSIDE_LETTERS: number;
export const INSIDE_AFTER: number;
export function lettersToGo(term: string): number;
export function looksInside(term: string): boolean;
export function keysAway(e: import("react").KeyboardEvent<HTMLInputElement>, touch?: boolean): void;
