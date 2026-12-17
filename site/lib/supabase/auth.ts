// Shared bits of the sign-in routes (app/api/auth/*): where to send someone after, and how to say what went wrong.

import "server-only";
import { NextResponse } from "next/server";

// Only a path on this site, never another origin ("//evil.com", "/\\evil.com").
export function safeNext(v: unknown, fallback = "/renders"): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\") || s.length > 500) return fallback;
  return s;
}

export function go(request: Request, to: string, params: Record<string, string | undefined> = {}) {
  const url = new URL(to, request.url);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
  return NextResponse.redirect(url, 303);
}

export async function form(request: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const type = request.headers.get("content-type") || "";
    if (type.includes("application/json")) {
      const j = await request.json();
      for (const [k, v] of Object.entries(j || {})) if (typeof v === "string") out[k] = v;
    } else {
      const f = await request.formData();
      for (const [k, v] of f.entries()) if (typeof v === "string") out[k] = v;
    }
  } catch {}
  return out;
}

// Supabase's messages, in the site's words where they're unclear.
export function plain(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "That email and password don't match. Try again, or get a sign-in link by email.";
  if (m.includes("already registered")) return "There's already an account with that email. Sign in instead.";
  if (m.includes("password should be")) return "Pick a password of at least 8 characters.";
  if (m.includes("rate limit")) return "Too many tries just now. Wait a minute and try again.";
  if (m.includes("email not confirmed")) return "Confirm your email first: the link is in your inbox.";
  return message;
}

export function notConfigured(request: Request, page: string) {
  return go(request, page, { error: "Sign-in isn't switched on yet. Try again soon." });
}
