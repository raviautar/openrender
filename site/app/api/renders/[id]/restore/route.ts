import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { go } from "@/lib/supabase/auth";

const wantsJson = (r: Request) => (r.headers.get("accept") || "").includes("application/json");

// Brings a render back from the trash (the list's Undo, the Trash page, and a trashed render's own link, as a form
// that then opens it).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await personAndClient(request);
  if (!user) return wantsJson(request) ? Response.json({ error: "sign in first" }, { status: 401 }) : go(request, "/signin", { next: `/a/${id}` });
  try {
    await theHost().restore(supabase, user, id);
    return wantsJson(request) ? Response.json({ ok: true, id }) : go(request, `/a/${encodeURIComponent(id)}`);
  } catch (e) {
    console.error("renders: restore", e instanceof Error ? e.message : e);
    return wantsJson(request) ? Response.json({ error: "restore_failed" }, { status: 400 }) : go(request, "/trash");
  }
}
