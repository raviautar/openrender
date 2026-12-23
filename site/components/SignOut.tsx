"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AUTH_COOKIE } from "@/lib/supabase/env";

// Signing out lands on the sign-in card, which says so (app/api/auth/signout).
export function SignOut() {
  const [state, setState] = useState<"loading" | "in">("loading");
  useEffect(() => {
    const has = document.cookie.split(/;\s*/).some((c) => c.startsWith(`${AUTH_COOKIE}=`) || c.startsWith(`${AUTH_COOKIE}.0=`));
    if (!has) {
      location.replace("/signin");
      return;
    }
    setState("in");
  }, []);

  return (
    <div className="gs-card gs-card-out">
      {state === "in" && (
        <>
          <h1 className="gs-title">Sign out?</h1>
          <p className="gs-sub">
            Your renders stay in your account. Sign in again any time to open them.
          </p>
          <form method="post" action="/api/auth/signout">
            <button className="hm-btn hm-btn-ink gs-submit">
              Sign out
            </button>
          </form>
          <Link className="hm-textlink" href="/renders">
            Back to your renders
          </Link>
        </>
      )}
    </div>
  );
}
