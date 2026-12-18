// Types for file-pass.mjs.
export const FILE_PASS: string;
export const PASS_HOURS: number;
export const PASS_PATH: RegExp;
export function makePass(secret: string | undefined, userId: string, now?: number): Promise<string | null>;
export function readPass(secret: string | undefined, value: string | undefined, now?: number): Promise<{ userId: string; exp: number } | null>;
