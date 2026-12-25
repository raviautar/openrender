export const UPLOAD_MAX: number;
export const UPLOAD_MINUTES: number;
export const UPLOAD_LIVE: number;
export const UPLOAD_KEEP_MS: number;
export function makeUploadPass(secret: string, userId: string, name: string, now?: number): { pass: string; until: number };
export function readUploadPass(secret: string | undefined, pass: string): { userId: string; nonce: string; until: number; name: string; key: string } | null;
export function uploadKey(userId: string, until: number, nonce: string): string;
export function uploadUntil(name: string): number;
export function receiveUpload(o: { secret: string; pass: string; length?: number; chunks: AsyncIterable<Uint8Array>; put: (key: string, buf: Buffer) => PromiseLike<{ error: { message: string } | null }>; waiting?: ((folder: string) => Promise<{ name: string; size: number }[] | null>) | null; remove?: ((key: string) => PromiseLike<unknown>) | null; now?: number }): Promise<{ status: number; text: string }>;
