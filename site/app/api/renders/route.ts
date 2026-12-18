import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { form, go } from "@/lib/supabase/auth";

const KINDS = ["design", "doc", "whiteboard", "slides", "sheet", "data", "design-system"];

// GET: your renders as JSON; with ?q=, the ids of those whose text holds the words. POST (form: kind, title?): a new
// render, then its page.
export async function GET(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user) return Response.json({ error: "sign in first" }, { status: 401 });
  const q = new URL(request.url).searchParams.get("q");
  if (q != null) {
    try { return Response.json({ ids: await theHost().search(supabase, q) }); }
    catch (e) { console.error("renders: search", e instanceof Error ? e.message : e); return Response.json({ ids: [] }); }
  }
  return Response.json(await theHost().list(supabase, user));
}

export async function POST(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user) return go(request, "/signin", { next: "/renders" });
  const f = await form(request);
  const kind = KINDS.includes(f.kind) ? f.kind : "design";
  try {
    const made = await theHost().create(supabase, user, { kind, title: (f.title || "").trim() || undefined });
    return go(request, `/a/${encodeURIComponent(made.id)}`);
  } catch (e) {
    console.error("renders: create", e instanceof Error ? e.message : e);
    return go(request, "/renders", { error: "create_failed" });
  }
}
