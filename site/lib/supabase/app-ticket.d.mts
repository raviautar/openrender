export const TICKET_MS: number;
export function isChallenge(c: unknown): c is string;
export function challengeOf(verifier: string): string;
export function sealTicket(t: { tokenHash: string; challenge: string }, secret: string, now?: number): string;
export function openTicket(ticket: unknown, verifier: unknown, secret: string, now?: number): string | null;
