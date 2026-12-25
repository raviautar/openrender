import { serve } from "@/lib/supabase/hosted";

// Search inside your renders (?q=, type=, limit=), answered for the signed-in person by lib/supabase/host.mjs. The
// request's signal goes along (serve), so a search the page dropped stops on the server too.
export const GET = serve;
