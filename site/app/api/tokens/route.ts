import { newToken } from "@/lib/supabase/agent.mjs";
import { personAndClient } from "@/lib/supabase/hosted";

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

// Agent tokens, managed with the browser session only (never with a token): GET lists them, POST {name} makes one
// and answers it once. Only its hash is stored.
export async function GET() {
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) return json(401, { error: "Sign in again to see your tokens." });
  const { data, error } = await supabase.from("agent_tokens").select("id, name, prefix, created_at, last_used_at").order("created_at", { ascending: false });
  if (error) return json(500, { error: "Couldn't load your tokens just now. Try again." });
  return json(200, { tokens: data });
}

// Plenty for every machine and agent someone has; a loop stops here.
const MAX_TOKENS = 25;

export async function POST(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) return json(401, { error: "Sign in again to make a token." });
  const body = await request.json().catch(() => ({}));
  const name = String(body?.name || "").trim().slice(0, 80) || "My agent";
  const { count, error: uncounted } = await supabase.from("agent_tokens").select("id", { count: "exact", head: true });
  if (uncounted) return json(500, { error: "Couldn't make a token just now. Try again." });
  if ((count ?? 0) >= MAX_TOKENS) return json(409, { error: `You've got ${MAX_TOKENS} tokens, which is the most you can have. Revoke one you don't use first.` });
  const t = newToken();
  const { data, error } = await supabase.from("agent_tokens")
    .insert({ name, token_hash: t.hash, prefix: t.prefix })
    .select("id, name, prefix, created_at, last_used_at").single();
  if (error) {
    console.error("tokens: could not make one", error.message);
    return json(500, { error: "Couldn't make a token just now. Try again." });
  }
  return json(201, { token: t.token, row: data });
}
