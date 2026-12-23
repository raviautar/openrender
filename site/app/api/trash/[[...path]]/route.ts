import { serve } from "@/lib/supabase/hosted";

// The Trash as on one's own computer, answered by lib/supabase/host.mjs: GET /api/trash (the Trash page reads it again
// after restoring or deleting several) and POST /api/trash/<id>/restore. For good is only the Trash page's own route.
export const GET = serve;
export const POST = serve;
