"use client";

import { useEffect } from "react";

// A private page brought back from the back-forward cache (after signing out, say) loads again from the server,
// which sends a signed-out person to sign in.
export function FreshOnBack() {
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  return null;
}
