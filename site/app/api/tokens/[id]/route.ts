import { personAndClient } from "@/lib/supabase/hosted";

// Revokes one of the signed-in person's tokens: any agent using it loses access at once.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, user } = await personAndClient();
  const headers = { "cache-control": "private, no-store" };
  if (!user || !supabase) return Response.json({ error: "Sign in again to revoke a token." }, { status: 401, headers });
  const { id } = await params;
  const { data, error } = await supabase.from("agent_tokens").delete().eq("id", id).select("id");
  if (error) {
    console.error("tokens: could not revoke", error.message);
    return Response.json({ error: "Couldn't revoke it just now. Try again." }, { status: 500, headers });
  }
  if (!data?.length) return Response.json({ error: "That token is already gone." }, { status: 404, headers });
  return Response.json({ ok: true }, { headers });
}
