// Shared bits of the sign-in routes (app/api/auth/*): where to send someone after, and how to say what went wrong.

import "server-only";
import { NextResponse } from "next/server";

// Only a path on this site, never another origin ("//evil.com", "/\\evil.com", "/\t/evil.com": URL parsing drops tabs
// and newlines, so any control character or backslash is refused, and the path must still resolve to this site).
export function safeNext(v: unknown, fallback = "/renders"): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s.startsWith("/") || s.startsWith("//") || s.length > 500 || /[\u0000-\u001f\u007f\\]/.test(s)) return fallback;
  try { if (new URL(s, "http://x.invalid").origin !== "http://x.invalid") return fallback; } catch { return fallback; }
  return s;
}

// A local dev server's routes see "localhost" in request.url whatever host was typed, so a sign-in started on
// 127.0.0.1 would finish on localhost, where its cookies aren't. A local host keeps the host the person is on.
function base(request: Request): string {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  return /^(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d+)?$/.test(host) ? `http://${host}/` : request.url;
}

export function go(request: Request, to: string, params: Record<string, string | undefined> = {}) {
  const url = new URL(to, base(request));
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

// Supabase's message as one of the codes the sign-in card knows (it shows fixed words per code, never text from the
// URL): bad_credentials, exists, weak_password, rate_limited, unconfirmed, missing_fields, link_expired, google_soon,
// google_failed, not_configured, session_ended. Anything else is "failed", which the card shows as a generic try again.
export function codeOf(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "bad_credentials";
  if (m.includes("already registered") || m.includes("already been registered")) return "exists";
  if (m.includes("password should") || m.includes("weak password") || m.includes("password is known")) return "weak_password";
  if (m.includes("rate limit") || m.includes("too many") || m.includes("only request this after")) return "rate_limited";
  if (m.includes("email not confirmed")) return "unconfirmed";
  if (m.includes("missing email") || m.includes("missing password")) return "missing_fields";
  // Supabase's built-in mailer only reaches the project team; until a mail sender is set up, links can't go out.
  if (m.includes("not authorized") || m.includes("error sending") || m.includes("smtp")) return "email_unavailable";
  return "failed";
}

export function notConfigured(request: Request, page: string) {
  return go(request, page, { error: "not_configured" });
}
