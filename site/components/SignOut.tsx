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
    <div className="auth-card center" style={{ justifyItems: "center", minHeight: 280 }}>
      {state === "in" && (
        <>
          <h1 className="h3">Heading off?</h1>
          <p className="muted" style={{ margin: 0 }}>
            Your renders stay tucked up safe in your account. Pop back in any time.
          </p>
          <form method="post" action="/api/auth/signout" style={{ width: "100%" }}>
            <button className="btn btn-dark btn-block" style={{ height: 48 }}>
              Sign out
            </button>
          </form>
          <Link className="linkish small" href="/renders">
            Nah, back to my renders
          </Link>
        </>
      )}
    </div>
  );
}
