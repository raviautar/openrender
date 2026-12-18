import { serve } from "@/lib/supabase/hosted";

// OpenRender's own API, answered for the signed-in person by lib/supabase/host.mjs.
export const GET = serve;
export const HEAD = serve;
export const POST = serve;
export const PUT = serve;
export const PATCH = serve;
export const DELETE = serve;

// Exports and board pictures run a browser, and pictures are kept after the response: room for both.
export const maxDuration = 120;
