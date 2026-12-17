"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const sp = useSearchParams();
  const error = sp.get("error");
  const sent = sp.get("sent");
  const nextRaw = sp.get("next");
  const next = nextRaw && nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : null;
  const [magic, setMagic] = useState(false);
  const [busy, setBusy] = useState(false);

  const action = mode === "signup" ? "/api/auth/signup" : magic ? "/api/auth/magic" : "/api/auth/signin";

  return (
    <div className="auth-card">
      <div className="stack">
        <h1 className="h3">{mode === "signup" ? "Make your account" : "Welcome back"}</h1>
        <p className="muted" style={{ margin: "8px 0 0" }}>
          {mode === "signup" ? "Free while in beta. Your renders stay visible only to you." : "Sign in to open your renders."}
        </p>
      </div>

      {error && (
        <div className="notice err" role="alert">
          {error}
        </div>
      )}
      {sent && (
        <div className="notice ok" role="status">
          Check your email for a sign-in link.
        </div>
      )}

      <a className="google" href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
        <GoogleG /> Continue with Google
      </a>
      <div className="or">or with email</div>

      <form method="post" action={action} className="auth-card" style={{ gap: 14 }} onSubmit={() => setBusy(true)}>
        {next && <input type="hidden" name="next" value={next} />}
        <label className="field">
          Email
          <input type="email" name="email" autoComplete="email" required placeholder="you@example.com" />
        </label>
        {!magic && (
          <label className="field">
            <span style={{ display: "flex", justifyContent: "space-between" }}>
              Password
              {mode === "signup" && <span className="muted small">8 characters or more</span>}
            </span>
            <input
              type="password"
              name="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={mode === "signup" ? 8 : undefined}
            />
          </label>
        )}
        <button className="btn btn-dark btn-block" style={{ height: 48 }} disabled={busy}>
          {busy ? "One moment…" : mode === "signup" ? "Create account" : magic ? "Email me a link" : "Sign in"}
        </button>
      </form>

      {mode === "signin" && (
        <button type="button" className="linkish" style={{ background: "none", border: 0, padding: 0, justifySelf: "start", fontSize: 14 }} onClick={() => setMagic((m) => !m)}>
          {magic ? "Use a password instead" : "Email me a sign-in link instead"}
        </button>
      )}

      <p className="muted small" style={{ margin: 0 }}>
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link className="linkish" href={`/signin${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link className="linkish" href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
              Make an account
            </Link>
          </>
        )}
      </p>
      {mode === "signup" && (
        <p className="muted small" style={{ margin: 0 }}>
          By signing up you agree to the{" "}
          <Link className="linkish" href="/terms">
            terms
          </Link>{" "}
          and{" "}
          <Link className="linkish" href="/privacy-policy">
            privacy policy
          </Link>
          .
        </p>
      )}
    </div>
  );
}
