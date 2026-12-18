// Supabase on the server: a client that acts as the signed-in person (their cookies, so row level security
// applies), and getUser() for pages. Server components, route handlers and server actions only.

import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { isConfigured, supabaseAnonKey, supabaseUrl } from "./env";
import { nameAndPhoto } from "./person";

export type SiteUser = { id: string; email: string | null; name: string; avatar: string | null };

export async function createClient() {
  const jar = await cookies();
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        // A server component can't set cookies; the proxy keeps the session fresh there.
        try { for (const { name, value, options } of list) jar.set(name, value, options); } catch {}
      },
    },
  });
}

// The signed-in person, checked with Supabase Auth, or null.
export async function getUser(): Promise<SiteUser | null> {
  if (!isConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const email = data.user.email ?? null;
  return { id: data.user.id, email, ...nameAndPhoto(data.user.user_metadata || {}, email) };
}
