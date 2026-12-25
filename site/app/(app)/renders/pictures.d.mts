// Types for pictures.mjs (plain JavaScript so the tests run it in Node).

export type CoverImg = { src: string; width: number; height: number; alt: ""; loading: "lazy"; decoding: "async"; draggable: false };
export function coverPicture(t: { w: number; h: number; url?: string } | null | undefined): CoverImg | null;
export function writtenLines(b: unknown): { x: number; y: number; w: number; h: number }[];
export function linePath(b: unknown): string | null;
export function stickerBox(b: unknown): { x: number; y: number; w: number; h: number } | null;
