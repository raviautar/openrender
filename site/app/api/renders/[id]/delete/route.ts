import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { go } from "@/lib/supabase/auth";

// Deletes one of your renders (its row and its files), then back to the list.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await personAndClient();
  if (!user) return go(request, "/signin", { next: "/renders" });
  try {
    await theHost().remove(supabase, user, id);
    return go(request, "/renders", { deleted: "1" });
  } catch (e) {
    console.error("renders: delete", e instanceof Error ? e.message : e);
    return go(request, "/renders", { error: "delete_failed" });
  }
}
