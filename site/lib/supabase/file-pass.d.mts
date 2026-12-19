// Types for file-pass.mjs.
export const FILE_PASS: string;
export const PASS_HOURS: number;
export const PASS_PATH: RegExp;
export function makePass(secret: string | undefined, userId: string, now?: number): Promise<string | null>;
export function readPass(secret: string | undefined, value: string | undefined, now?: number): Promise<{ userId: string; exp: number } | null>;
export const PASS_BLOB: RegExp;
export function makeFontKey(secret: string | undefined, userId: string, pathname: string, now?: number): Promise<string | null>;
export function readFontKey(secret: string | undefined, value: string | undefined, pathname: string, now?: number): Promise<{ userId: string; exp: number } | null>;
export function withFontKeys(secret: string, userId: string, text: string, base: string, now?: number): Promise<string>;
