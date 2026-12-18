"use client";

import { useEffect } from "react";

// Signed-in pages, in the browser:
// - a private page brought back from the back-forward cache (after signing out, say) loads again from the server,
//   which sends a signed-out person to sign in;
// - the sign-in method the card was waiting on (Google, GitHub or email) becomes its "Last used", as the site's
//   Nav does on the public pages, since signing in usually lands here;
// - the avatar's menu closes on a click outside it or Escape.
export function FreshOnBack() {
  useEffect(() => {
    try {
      const p = JSON.parse(sessionStorage.getItem("or-pending") || "null");
      if (p?.method) localStorage.setItem("or-last-method", p.method);
      sessionStorage.removeItem("or-pending");
    } catch {}
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    window.addEventListener("pageshow", onShow);
    // The avatar's menu (a <details>) closes on a click elsewhere or Escape, like every other menu.
    const open = () => document.querySelector<HTMLDetailsElement>("details.app-account[open]");
    const onDown = (e: PointerEvent) => { const d = open(); if (d && !d.contains(e.target as Node)) d.open = false; };
    const onKey = (e: KeyboardEvent) => {
      const d = open();
      if (!d || e.key !== "Escape" || e.defaultPrevented) return;
      const inMenu = d.contains(document.activeElement) || document.activeElement === document.body;
      d.open = false;
      if (inMenu) d.querySelector("summary")?.focus();   // never pulls focus out of a field elsewhere
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return null;
}
