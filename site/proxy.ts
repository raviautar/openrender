import type { NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/middleware";

// Keeps the Supabase session fresh (lib/supabase/middleware.ts).
export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|viewer/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$).*)"],
};
