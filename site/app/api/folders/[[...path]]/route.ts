import { serve } from "@/lib/supabase/hosted";

// No folders on the hosted site yet: lib/supabase/host.mjs says so in a sentence, for a page or an agent that asks.
export const GET = serve;
export const POST = serve;
export const PATCH = serve;
export const DELETE = serve;
