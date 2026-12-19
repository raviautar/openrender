import { serve } from "@/lib/supabase/hosted";

// What a new design or deck starts on: kept by lib/supabase/host-defaults.mjs in the person's own folder of the bucket.
export const GET = serve;
export const HEAD = serve;
export const PUT = serve;
