import { createClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/supabase/env";
import { codeOf, form, go, notConfigured, safeNext } from "@/lib/supabase/auth";

// Email and password. Form fields: email, password, next?
export async function POST(request: Request) {
  if (!isConfigured()) return notConfigured(request, "/signin");
  const f = await form(request);
  const next = safeNext(f.next);
  const email = (f.email || "").trim();
  if (!email || !f.password) return go(request, "/signin", { error: "missing_fields", next: f.next });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: f.password });
  if (error) return go(request, "/signin", { error: codeOf(error.message), next: f.next });
  return go(request, next);
}
