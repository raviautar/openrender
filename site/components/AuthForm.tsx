"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Mode = "signin" | "signup";
type Method = "google" | "email";
// Sign-in links by email stay hidden until the hosted project has a mail sender. NEXT_PUBLIC_EMAIL_LINKS=on shows them.
const EMAIL_LINKS = process.env.NEXT_PUBLIC_EMAIL_LINKS === "on";
const LAST = "or-last-method";
const PENDING = "or-pending";

// Only our own words ever show on the card: the URL carries a code, never text, so a link can't put words in our mouth.
const ERRORS: Record<string, string> = {
  bad_credentials: EMAIL_LINKS ? "That email and password don't match. Try again, or get a sign-in link by email." : "That email and password don't match. Try again.",
  exists: "There's already an account with that email. Sign in instead.",
  weak_password: "Pick a password of at least 8 characters.",
  rate_limited: "Too many tries just now. Wait a minute and try again.",
  unconfirmed: "Confirm your email first: the link is in your inbox.",
  missing_fields: "Fill in your email and password.",
  link_expired: "That link didn't work or has expired. Get a new one below.",
  google_soon: "Sign in with Google is coming soon. Use your email for now.",
  google_failed: "Google sign-in didn't start. Try again, or use your email.",
  not_configured: "Sign-in isn't switched on yet. Try again soon.",
  session_ended: "Your session ended. Sign in again to pick up where you left off.",
  email_unavailable: "Email links aren't switched on yet. Sign in with your password for now.",
};
const errorText = (code: string) => ERRORS[code] ?? "That didn't work. Try again.";
// Google stays hidden until its OAuth client exists. Set NEXT_PUBLIC_GOOGLE_SIGNIN=on at build time to show it.
const GOOGLE = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "on";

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

/** The mark, peeking over the card's corner. */
function Peeker() {
  return (
    <svg className="peeker" viewBox="0 0 120 90" aria-hidden="true">
      <rect x="14" y="8" width="92" height="92" rx="26" fill="#3d6df2" />
      <circle cx="46" cy="40" r="11" fill="#fff" />
      <circle cx="78" cy="40" r="11" fill="#fff" />
      <circle className="pupil" cx="49" cy="43" r="5" fill="#121a33" />
      <circle className="pupil" cx="81" cy="43" r="5" fill="#121a33" />
      <rect x="2" y="64" width="34" height="18" rx="9" fill="#3d6df2" stroke="#121a33" strokeWidth="2" />
      <rect x="84" y="64" width="34" height="18" rx="9" fill="#3d6df2" stroke="#121a33" strokeWidth="2" />
    </svg>
  );
}

export function AuthForm({ initial }: { initial: Mode }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [notice, setNotice] = useState<{ kind: "err" | "ok"; text: string; code?: string } | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [last, setLast] = useState<Method | null>(null);
  const [magic, setMagic] = useState(false);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [showPw, setShowPw] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const n = sp.get("next");
    const nextOk = n && n.startsWith("/") && !n.startsWith("//") ? n : null;
    if (nextOk) setNext(nextOk);
    const err = sp.get("error");
    let pending: { email?: string; mode?: Mode; magic?: boolean } = {};
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING) || "{}");
    } catch {}
    if (err) {
      setNotice({ kind: "err", text: errorText(err).replace(/ Sign in instead\.$/, ""), code: err });
      // Put back what they typed and the way they were signing in.
      if (pending.email) setEmail(pending.email);
      if (pending.mode) setMode(pending.mode);
      if (EMAIL_LINKS && pending.magic && err !== "email_unavailable") setMagic(true);
      sessionStorage.removeItem(PENDING);
    } else if (sp.has("sent")) {
      setNotice({ kind: "ok", text: "Check your email: the sign-in link is on its way." });
      if (pending.email) setEmail(pending.email);
    } else if (sp.has("signedout")) setNotice({ kind: "ok", text: "You're signed out. Your renders are safe until you're back." });
    // Shown once: a refresh gives a clean card.
    if (err || sp.has("sent") || sp.has("signedout")) history.replaceState(null, "", location.pathname + (nextOk ? `?next=${encodeURIComponent(nextOk)}` : ""));
    const l = localStorage.getItem(LAST);
    if (l === "google" || l === "email") setLast(l);
    // Back/forward cache can restore a busy button; reset it.
    const show = () => setBusy(false);
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);

  function switchMode(m: Mode) {
    setMode(m);
    if (notice?.code === "exists") setNotice(null);
    setMagic(false);
    const url = m === "signup" ? "/signup" : "/signin";
    const q = next ? `?next=${encodeURIComponent(next)}` : "";
    history.replaceState(null, "", url + q);
    document.title = `${m === "signup" ? "Create your account" : "Sign in"} · OpenRender`;
  }

  const action = mode === "signup" ? "/api/auth/signup" : magic ? "/api/auth/magic" : "/api/auth/signin";
  const q = next ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <div className="gs-card">
      <Peeker />
      <h1 className="gs-title">Get started</h1>
      <p className="gs-sub">{mode === "signup" ? "Make a free account. Your renders stay visible only to you." : "Welcome back. Sign in to open your renders."}</p>

      <div className="gs-tabs" role="tablist" aria-label="Sign in or create an account">
        <button role="tab" aria-selected={mode === "signin"} onClick={() => switchMode("signin")}>
          Sign in
        </button>
        <button role="tab" aria-selected={mode === "signup"} onClick={() => switchMode("signup")}>
          Create account
        </button>
        <span className="gs-tab-pill" style={{ transform: mode === "signup" ? "translateX(100%)" : "none" }} />
      </div>

      {notice && (
        <div className={`notice ${notice.kind}`} role={notice.kind === "err" ? "alert" : "status"}>
          {notice.text}
          {notice.code === "exists" && mode === "signup" && (
            <>
              {" "}
              <button type="button" className="notice-action" onClick={() => switchMode("signin")}>
                Sign in instead
              </button>
            </>
          )}
        </div>
      )}



      <form
        method="post"
        action={action}
        className={`gs-form${GOOGLE && last === "email" ? " last" : ""}`}
        onSubmit={() => {
          setBusy(true);
          // Marked Last used only once a session shows up (the nav does that), never after a failed try.
          sessionStorage.setItem(PENDING, JSON.stringify({ email, mode, magic, method: "email" }));
        }}
      >
        {GOOGLE && last === "email" && <span className="gs-last">Last used</span>}
        {next && <input type="hidden" name="next" value={next} />}
        <label className="field">
          Email
          <input type="email" name="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {!magic && (
          <div className="field">
            <label htmlFor="pw">Password</label>
            <div className="pw">
              <input
                id="pw"
                type={showPw ? "text" : "password"}
                name="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
                minLength={mode === "signup" ? 8 : undefined}
                aria-describedby={mode === "signup" ? "pw-hint" : undefined}
              />
              <button type="button" className="pw-toggle" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw} aria-label={showPw ? "Hide password" : "Show password"}>
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
            {mode === "signup" && (
              <span id="pw-hint" className="muted small" style={{ fontWeight: 400 }}>
                8 characters or more
              </span>
            )}
          </div>
        )}
        <button className="btn btn-primary btn-block gs-submit" disabled={busy}>
          {busy ? "One moment…" : mode === "signup" ? "Create account" : magic ? "Email me a link" : "Continue"}
        </button>
      </form>

      {GOOGLE && (
        <>
          <div className="or">or</div>
          <a className={`gs-provider${last === "google" ? " last" : ""}`} href={`/api/auth/google${q}`} onClick={() => sessionStorage.setItem(PENDING, JSON.stringify({ mode, method: "google" }))}>
            <GoogleG /> Continue with Google
            {last === "google" && <span className="gs-last">Last used</span>}
          </a>
        </>
      )}

      {mode === "signin" ? (
        EMAIL_LINKS && (
          <button type="button" className="linkish gs-alt" onClick={() => setMagic((m) => !m)}>
            {magic ? "Use a password instead" : "Forgot it? Email me a sign-in link"}
          </button>
        )
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          By creating an account you agree to the{" "}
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
