import type { NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/middleware";

// Keeps the Supabase session fresh (lib/supabase/middleware.ts). Every request it runs for is a second call on Vercel, so
// two go past it: the question an open page asks all day (api/events: its route refreshes the session itself, and the
// page reads something else every ten minutes, which renews the file pass), and an agent's calls (api/mcp: a token, no session).
export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!api/(?:events|mcp)$|_next/static|_next/image|viewer/|at/|of/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$).*)"],
};
