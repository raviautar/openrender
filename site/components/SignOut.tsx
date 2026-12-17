"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function SignOut() {
  const [state, setState] = useState<"loading" | "in" | "out">("loading");
  useEffect(() => {
    const done = new URLSearchParams(location.search).has("done");
    const has = /(?:^|;\s*)sb-[^=]+-auth-token(?:\.0)?=/.test(document.cookie);
    if (!has && !done) {
      location.replace("/signin");
      return;
    }
    setState(done || !has ? "out" : "in");
  }, []);

  return (
    <div className="auth-card center" style={{ justifyItems: "center", minHeight: 280 }}>
      {state === "in" && (
        <>
          <h1 className="h3">Sign out?</h1>
          <p className="muted" style={{ margin: 0 }}>
            Your renders stay safe in your account. Sign back in any time.
          </p>
          <form method="post" action="/api/auth/signout" style={{ width: "100%" }}>
            <input type="hidden" name="next" value="/signout?done=1" />
            <button className="btn btn-dark btn-block" style={{ height: 48 }}>
              Sign out
            </button>
          </form>
          <Link className="linkish small" href="/renders">
            Back to your renders
          </Link>
        </>
      )}
      {state === "out" && (
        <>
          <h1 className="h3">You&apos;re signed out.</h1>
          <p className="muted" style={{ margin: 0 }}>
            See you soon. Your renders are waiting where you left them.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
            <Link className="btn btn-primary" href="/signin">
              Sign in again
            </Link>
            <Link className="btn btn-ghost" href="/">
              Home
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
