import { personAndClient, theHost } from "@/lib/supabase/hosted";

// Deletes a render for good: only one that's in the trash (the Trash page's "Delete for good"), and only by the
// person in their browser. An agent token can put things in the trash, never empty it: the trash stays the safety net.
// The page sends {deletedAt}, when the render it showed went in the Trash: one restored and deleted again since (another
// tab, an agent) is a newer one in the Trash and stays.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (request.headers.has("authorization")) return Response.json({ error: "only from the Trash page" }, { status: 403 });
  const { supabase, user } = await personAndClient(request);
  if (!user || !supabase) return Response.json({ error: "sign in first" }, { status: 401 });
  const body = await request.json().catch(() => null) as { deletedAt?: unknown } | null;
  const shown = typeof body?.deletedAt === "string" ? Date.parse(body.deletedAt) : NaN;
  // A moment after the time shown: the database keeps microseconds, the page milliseconds.
  const before = Number.isFinite(shown) ? new Date(shown + 1).toISOString() : null;
  try {
    await theHost().purge(supabase, user, id, { trashedOnly: true, before });
    return Response.json({ ok: true, id });
  } catch (e) {
    if ((e as { status?: number })?.status === 404) return Response.json({ error: "not_in_trash" }, { status: 404 });
    console.error("renders: purge", e instanceof Error ? e.message : e);
    // Out of the Trash already, with some of its files left for the next pass: it's gone for the person.
    if ((e as { data?: { gone?: boolean } })?.data?.gone) return Response.json({ ok: true, id, later: true });
    return Response.json({ error: "purge_failed" }, { status: 400 });
  }
}
