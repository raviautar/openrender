// Supabase on the server: a client that acts as the signed-in person (their cookies, so row level security
// applies), and getUser() for pages. Server components, route handlers and server actions only.

import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { calmAuth, claimsSoon } from "./claims.mjs";
import { nameAndPhoto } from "./person";

export type SiteUser = { id: string; email: string | null; name: string; avatar: string | null };

export async function createClient() {
  const jar = await cookies(), calm = calmAuth();
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    global: { fetch: calm.fetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        if (calm.limited) return;
        // A server component can't set cookies; the proxy keeps the session fresh there.
        try { for (const { name, value, options } of list) jar.set(name, value, options); } catch {}
      },
    },
  });
}

// The signed-in person, or null: the session's token checked against the project's signing keys, as every other
// signed-in page does (hosted.ts personAndClient). No trip to Supabase Auth, so a slow moment there can't show a
// signed-in person "Sign in" at the top of their own page.
export async function getUser(): Promise<SiteUser | null> {
  if (!isConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await claimsSoon(supabase);
  const c = data?.claims;
  if (error || !c?.sub) return null;
  const email = typeof c.email === "string" ? c.email : null;
  return { id: c.sub, email, ...nameAndPhoto((c.user_metadata || {}) as Record<string, unknown>, email) };
}
