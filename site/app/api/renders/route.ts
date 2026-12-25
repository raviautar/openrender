import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { form, go } from "@/lib/supabase/auth";

const KINDS = ["design", "doc", "whiteboard", "slides", "sheet", "data", "design-system"];

// GET: your renders as JSON (GET /api/search finds words in them). POST (form: kind, title?, zone?: a sheet’s time zone): a new render, then its page.
export async function GET(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user) return Response.json({ error: "sign in first" }, { status: 401 });
  // ?stamp: how many and the newest change, for the home looking again (renders/fresh.mjs) without every card.
  if (new URL(request.url).searchParams.has("stamp")) return Response.json(await theHost().stamp(supabase, user), { headers: { "cache-control": "no-store" } });
  return Response.json(await theHost().list(supabase, user));
}

export async function POST(request: Request) {
  const { supabase, user } = await personAndClient();
  if (!user) return go(request, "/signin", { next: "/renders" });
  const f = await form(request);
  const kind = KINDS.includes(f.kind) ? f.kind : "design";
  try {
    const made = await theHost().create(supabase, user, { kind, title: (f.title || "").trim() || undefined, timeZone: f.zone || undefined });
    return go(request, `/a/${encodeURIComponent(made.id)}`);
  } catch (e) {
    console.error("renders: create", e instanceof Error ? e.message : e);
    return go(request, "/renders", { error: "create_failed" });
  }
}
