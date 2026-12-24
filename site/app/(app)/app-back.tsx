"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// The app on a phone's home screen has no browser bar, so no back: here a back arrow, only there, and only where there
// is a page of this site to go back to (Your renders after signing in has none: back would be the sign-in card).
export function AppBack() {
  const path = usePathname();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const app = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let from = "";
    try { const r = new URL(document.referrer); if (r.origin === location.origin) from = r.pathname; } catch {}
    const back = history.length > 1 && (path !== "/renders" || from.startsWith("/a/") || from === "/connect" || from === "/trash");
    setOn(app && back);
  }, [path]);
  if (!on) return null;
  return (
    <button type="button" className="app-back" aria-label="Back" onClick={() => history.back()}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
    </button>
  );
}
