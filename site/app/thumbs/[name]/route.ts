import { serve } from "@/lib/supabase/hosted";

// A board picture (/thumbs/<hash>-<w>x<h>.jpg), the signed-in person's, from this instance or their bucket folder.
export const GET = serve;
export const HEAD = serve;
