"use client";

import { useEffect } from "react";

// Signed-in pages, in the browser:
// - a private page brought back from the back-forward cache (after signing out, say) loads again from the server,
//   which sends a signed-out person to sign in;
// - the sign-in method the card was waiting on (Google, GitHub or email) becomes its "Last used", as the site's
//   Nav does on the public pages, since signing in usually lands here.
export function FreshOnBack() {
  useEffect(() => {
    try {
      const p = JSON.parse(sessionStorage.getItem("or-pending") || "null");
      if (p?.method) localStorage.setItem("or-last-method", p.method);
      sessionStorage.removeItem("or-pending");
    } catch {}
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  return null;
}
