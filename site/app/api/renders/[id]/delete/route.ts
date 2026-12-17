import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { go } from "@/lib/supabase/auth";

const wantsJson = (r: Request) => (r.headers.get("accept") || "").includes("application/json");

// Moves one of your renders to the trash (back with /restore for 30 days), then back to the list. The list page
// asks for JSON and stays put, with an Undo.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await personAndClient(request);
  if (!user) return wantsJson(request) ? Response.json({ error: "sign in first" }, { status: 401 }) : go(request, "/signin", { next: "/renders" });
  try {
    await theHost().remove(supabase, user, id);
    return wantsJson(request) ? Response.json({ ok: true, id }) : go(request, "/renders", { deleted: "1" });
  } catch (e) {
    console.error("renders: delete", e instanceof Error ? e.message : e);
    return wantsJson(request) ? Response.json({ error: "delete_failed" }, { status: 400 }) : go(request, "/renders", { error: "delete_failed" });
  }
}
