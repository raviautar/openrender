import { personAndClient, theHost } from "@/lib/supabase/hosted";

// Brings a render back from the trash (the list's Undo).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await personAndClient(request);
  if (!user) return Response.json({ error: "sign in first" }, { status: 401 });
  try {
    await theHost().restore(supabase, user, id);
    return Response.json({ ok: true, id });
  } catch (e) {
    console.error("renders: restore", e instanceof Error ? e.message : e);
    return Response.json({ error: "restore_failed" }, { status: 400 });
  }
}
