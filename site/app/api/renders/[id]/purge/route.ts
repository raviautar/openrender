import { personAndClient, theHost } from "@/lib/supabase/hosted";

// Deletes a render for good: only one that's already in the trash (the Trash page's "Delete for good").
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await personAndClient(request);
  if (!user || !supabase) return Response.json({ error: "sign in first" }, { status: 401 });
  try {
    const { data } = await supabase.from("renders").select("id").eq("id", id).not("deleted_at", "is", null).maybeSingle();
    if (!data) return Response.json({ error: "not in the trash" }, { status: 404 });
    await theHost().purge(supabase, user, id);
    return Response.json({ ok: true, id });
  } catch (e) {
    console.error("renders: purge", e instanceof Error ? e.message : e);
    return Response.json({ error: "purge_failed" }, { status: 400 });
  }
}
