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

export function isConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

// The origin links point back to: the env var when set, else the request's own.
export function siteUrl(request?: Request): string {
  const v = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (v) return v;
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}
