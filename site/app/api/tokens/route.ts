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
  if (error) return json(500, { error: "Couldn't load your tokens just now." });
  return json(200, { tokens: data });
}

export async function POST(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) return json(401, { error: "Sign in again to make a token." });
  const body = await request.json().catch(() => ({}));
  const name = String(body?.name || "").trim().slice(0, 80) || "My agent";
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
