// Types for host.mjs (plain JavaScript so the tests run it in Node).

import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET: string;
export const KINDS: string[];
export const TRASH_DAYS: number;
export function filesUnder(storage: ReturnType<SupabaseClient["storage"]["from"]>, prefix: string): Promise<string[]>;
export function blobPaths(userId: string, id: string, blobs: Record<string, unknown> | null | undefined): string[];
export function purgeRow(supabase: SupabaseClient, ownerId: string, id: string, opts?: { trashedOnly?: boolean; before?: string | null }): Promise<boolean>;
export function purgeExpired(supabase: SupabaseClient, ownerId?: string | null, opts?: { limit?: number; until?: number }): Promise<string[]>;
export class HostError extends Error { status: number; constructor(status: number, message: string); }
export function safePath(rel: string): string | null;
export function readFolder(dir: string): Map<string, Buffer>;
export function isText(buf: Buffer): boolean;

// name and avatar (a photo's https address): who the signed-in person is; null when the request doesn't know (a file
// pass, an agent token), and what an earlier request said stays.
export type HostUser = { id: string; email?: string | null; name?: string | null; avatar?: string | null };
export type HostRequest = { method: string; url: string; headers?: Record<string, string>; body?: Buffer | null; signal?: AbortSignal | null };
// more: the end of a page that goes ahead of it (a render's page: its first answers).
export type HostResponse = { status: number; headers: Record<string, string | number>; body: Buffer; more?: Promise<Buffer> };
export type HostCard = { v?: number; preview: Record<string, unknown> | null; thumbnail: { board?: string; w: number; h: number; src: string; url?: string } | null };   // url: the cover's picture, once kept
export type HostArtifact = { id: string; type: string; title: string; summary: string; pinned: boolean; createdAt: string; updatedAt: string; openedAt: string | null; url: string; card: HostCard | null };

// marks: [start, end] of each match in text (titleMarks: in the title). unread: how many more renders may hold the words
// but weren't read, when very many do.
export type HostHit = { kind: "text" | "comment" | "chat"; where: string; text: string; marks: [number, number][]; url: string };
export type HostFound = { id: string; type: string; title: string; updatedAt: string; openedAt: string | null; pinned: boolean; url: string; titleMarks: [number, number][]; hits: HostHit[]; more: number; day?: string; near?: boolean; then?: boolean; named?: boolean };
// day: the day or week asked for in the words ("Tuesday, Dec 22", "yesterday", "last week"); on a result, that it is
// there for being made, changed or opened then. near: nothing had the words as typed, and this name is a slip away.
export type HostSearch = { q: string; total: number; unread?: number; day?: string; named?: number; results: HostFound[] };

export type HostBrowser = { path: string; ready(): Promise<unknown> };
export function createHost(opts: { repoRoot: string; tmpRoot?: string; browser?: HostBrowser | null; offersExport?: boolean; hashedFiles?: boolean }): {
  handle(req: HostRequest, ctx: { supabase: SupabaseClient | null; user: HostUser | null }): Promise<HostResponse>;
  list(supabase: SupabaseClient, user?: HostUser): Promise<HostArtifact[]>;
  stamp(supabase: SupabaseClient, user: HostUser): Promise<{ n: number | null; at: string | null }>;
  // Your renders that hold every word typed, best first, with the words around each match (GET /api/search).
  search(supabase: SupabaseClient, q: string, opts?: { types?: string[] | null; limit?: number; user?: HostUser | null; offset?: number | null; signal?: AbortSignal | null }): Promise<HostSearch>;
  trashed(supabase: SupabaseClient, user?: HostUser): Promise<{ id: string; type: string; title: string; editedAt?: string; deletedAt: string; goesAt: string }[]>;
  create(supabase: SupabaseClient, user: HostUser, opts: { kind?: string; title?: string; designSystem?: string | null; timeZone?: string }): Promise<{ id: string; type: string; title: string; url: string }>;
  remove(supabase: SupabaseClient, user: HostUser, id: string): Promise<void>;   // to the trash
  restore(supabase: SupabaseClient, user: HostUser, id: string): Promise<void>;
  purge(supabase: SupabaseClient, user: HostUser, id: string, opts?: { trashedOnly?: boolean; before?: string | null }): Promise<void>;   // for good
  forget(userId: string): Promise<void>;   // a deleted account
  // an agent's reads and doings since the last take, for the person's open pages (sent over Supabase Realtime, after the answer)
  takeSigns(userId: string): { type: "agent"; id: string; state: string; where?: string; agent?: { name?: string } }[];
  sendSigns(userId: string, signs: { id: string; state: string; where?: string; agent?: { name?: string } }[]): Promise<void>;
  settle(supabase: SupabaseClient | null, user: HostUser | null, waitMs?: number): Promise<void>;   // after a response: board pictures taken and kept
  close(): Promise<void>;
};
