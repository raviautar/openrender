import { personAndClient, theHost } from "@/lib/supabase/hosted";

// Deletes a render for good: only one that's in the trash (the Trash page's "Delete for good"), and only by the
// person in their browser. An agent token can put things in the trash, never empty it: the trash stays the safety net.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (request.headers.has("authorization")) return Response.json({ error: "only from the Trash page" }, { status: 403 });
  const { supabase, user } = await personAndClient(request);
  if (!user || !supabase) return Response.json({ error: "sign in first" }, { status: 401 });
  try {
    await theHost().purge(supabase, user, id, { trashedOnly: true });
    return Response.json({ ok: true, id });
  } catch (e) {
    if ((e as { status?: number })?.status === 404) return Response.json({ error: "not_in_trash" }, { status: 404 });
    console.error("renders: purge", e instanceof Error ? e.message : e);
    return Response.json({ error: "purge_failed" }, { status: 400 });
  }
}
