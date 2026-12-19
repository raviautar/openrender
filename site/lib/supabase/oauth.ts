// Sign in with Google or GitHub, through Supabase. A provider is offered only once it's switched on in the
// Supabase project (its public /auth/v1/settings says so), so nobody lands on a raw "provider is not enabled" page.

import "server-only";
import { createClient } from "./server";
import { isConfigured, authOrigin, supabaseAnonKey, supabaseUrl } from "./env";
import { go, notConfigured, safeNext } from "./auth";

export type Provider = "google" | "github";

let cached: { at: number; on: Record<string, boolean> } | null = null;

// Which providers the Supabase project has switched on (asked at most once a minute).
export async function providersOn(): Promise<Record<string, boolean>> {
  if (cached && Date.now() - cached.at < 60_000) return cached.on;
  try {
    const r = await fetch(`${supabaseUrl()}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey() }, cache: "no-store" });
    const j = await r.json();
    cached = { at: Date.now(), on: { google: !!j?.external?.google, github: !!j?.external?.github } };
  } catch {
    cached = { at: Date.now(), on: { google: false, github: false } };
  }
  return cached.on;
}

// forApp: the phone app's sign-in (app/api/auth/app), which picks where it ends and always shows Google's account
// chooser, so a browser that's already signed in to Google still asks which account goes to the app.
export async function startOAuth(request: Request, provider: Provider, forApp?: { next: string }) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const next = forApp ? forApp.next : safeNext(new URL(request.url).searchParams.get("next"));
  if (!(await providersOn())[provider]) return go(request, "/signin", { error: `${provider}_soon`, next });
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${authOrigin(request)}/api/auth/callback?via=oauth&next=${encodeURIComponent(next)}`,
      // Name and email only: returning people see no consent screen.
      scopes: provider === "github" ? "read:user user:email" : "openid email profile",
      ...(forApp && provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
    },
  });
  if (error || !data.url) {
    console.error(`auth: ${provider} didn't start`, error?.message);
    return go(request, "/signin", { error: `${provider}_failed`, next });
  }
  return go(request, data.url);
}
