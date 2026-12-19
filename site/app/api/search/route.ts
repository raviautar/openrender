import { serve } from "@/lib/supabase/hosted";

// Search inside your renders (?q=, type=, limit=), answered for the signed-in person by lib/supabase/host.mjs.
export const GET = serve;
