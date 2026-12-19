// Where the site's Supabase project and the site itself live. Set in Vercel (and site/.env.local for dev).
//   NEXT_PUBLIC_SUPABASE_URL        the project's API URL
//   NEXT_PUBLIC_SUPABASE_ANON_KEY   its public (anon or publishable) key; row level security does the guarding
//   NEXT_PUBLIC_SITE_URL            this site's own origin, for email and OAuth return links

export function supabaseUrl(): string {
  const v = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!v) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  return v;
}

export function supabaseAnonKey(): string {
  const v = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!v) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
  return v;
}

// The session cookie's name, as supabase-js names it: sb-<first label of the project's host>-auth-token (chunked as
// .0, .1 when long). Matched exactly, so another Supabase app's cookie on the same host (every app on localhost, say)
// or a sign-in's code verifier never counts as signed in here.
export const AUTH_COOKIE = (() => {
  try {
    return `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").hostname.split(".")[0]}-auth-token`;
  } catch {
    return "sb-auth-token";
  }
})();

export function isConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

// Hosts a sign-in may come back to, each also on the Supabase project's redirect allow list. A sign-in started on
// one of them returns to it, so its own cookies (the PKCE code verifier, the session) are the ones used.
const AUTH_HOSTS = new Set([
  "openrender-site.vercel.app",
  "openrender-staging.vercel.app",
  "openrender-staging-critic.vercel.app",
  "openrender-staging-first.vercel.app",
]);

// Where Google, GitHub and the email link send people back: the request's host when it's on the list (or a local
// dev server), else NEXT_PUBLIC_SITE_URL.
export function authOrigin(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = (forwarded || new URL(request.url).host).toLowerCase();
  if (AUTH_HOSTS.has(host)) return `https://${host}`;
  if (/^(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d+)?$/.test(host)) return `http://${host}`;
  return siteUrl(request);
}

// The origin links point back to: the env var when set, else the request's own (a page passes its headers).
export function siteUrl(request?: Request, headers?: Headers): string {
  const v = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (v) return v;
  if (request) return new URL(request.url).origin;
  const host = (headers?.get("x-forwarded-host") || headers?.get("host") || "").split(",")[0].trim();
  if (host) return `${(headers?.get("x-forwarded-proto") || "http").split(",")[0].trim()}://${host}`;
  return "http://localhost:3000";
}
