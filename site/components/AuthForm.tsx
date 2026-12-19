"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { safeNext } from "@/lib/supabase/next-path.mjs";

type Method = "google" | "github" | "email";

// Each way in shows once it's switched on, set at build time: NEXT_PUBLIC_GOOGLE_SIGNIN, NEXT_PUBLIC_GITHUB_SIGNIN
// and NEXT_PUBLIC_EMAIL_LINKS = "on". No passwords anywhere: the email link makes the account when there isn't one.
const GOOGLE = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "on";
const GITHUB = process.env.NEXT_PUBLIC_GITHUB_SIGNIN === "on";
const EMAIL = process.env.NEXT_PUBLIC_EMAIL_LINKS === "on";
const LAST = "or-last-method";
const PENDING = "or-pending";

// Only our own words ever show on the card: the URL carries a code, never text, so a link can't put words in our mouth.
const ERRORS: Record<string, string> = {
  rate_limited: "Whoa, lots of tries there. Give it a minute and go again.",
  bad_email: "That email looks a bit off. Mind checking it?",
  missing_fields: "We'll need your email for that one.",
  link_expired: "That link's gone stale or was already used. Grab a fresh one below.",
  google_soon: "Google sign-in is nearly here. Use your email for now.",
  google_failed: "Google didn't play along that time. Try again, or use your email.",
  github_soon: "GitHub sign-in is nearly here. Use your email for now.",
  github_failed: "GitHub didn't play along that time. Try again, or use your email.",
  not_configured: "Sign-in is still warming up. Pop back soon.",
  session_ended: "You've been signed out for a bit. Sign in and pick up right where you left off.",
  email_unavailable: "Our postie is having a moment. Try again in a minute.",
};
const errorText = (code: string) => ERRORS[code] ?? "Hmm, that didn't work. Mind trying again?";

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

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  );
}

/** One card for signing in and signing up: Google, GitHub, then an emailed sign-in link. */
/** A little blue friend peeking over the card. */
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

export function AuthForm() {
  const [notice, setNotice] = useState<{ kind: "err" | "ok"; text: string } | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [last, setLast] = useState<Method | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");

  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const nextOk = safeNext(sp.get("next"), "") || null;
    if (nextOk) setNext(nextOk);
    let pending: { email?: string; method?: Method } = {};
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING) || "{}");
    } catch {}
    const err = sp.get("error");
    if (err) {
      setNotice({ kind: "err", text: errorText(err) });
      if (pending.email) setEmail(pending.email);
    } else if (sp.has("sent")) {
      setSent(pending.email || "");
      if (pending.email) setEmail(pending.email);
    } else if (sp.has("signedout")) setNotice({ kind: "ok", text: nextOk?.startsWith("/a/")
      ? "Signed out. Now sign in with the account that render belongs to."
      : "You're signed out. Your renders will wait right here for you." });
    // Shown once: a refresh gives a clean card (the sent state stays while this tab is open).
    if (err || sp.has("signedout")) history.replaceState(null, "", location.pathname + (nextOk ? `?next=${encodeURIComponent(nextOk)}` : ""));
    const l = localStorage.getItem(LAST);
    if (l === "google" || l === "github" || l === "email") setLast(l);
    // Back/forward cache can restore a busy button; reset it.
    const show = () => setBusy(false);
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);

  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  const pend = (method: Method, extra: object = {}) => sessionStorage.setItem(PENDING, JSON.stringify({ method, ...extra }));
  const none = !GOOGLE && !GITHUB && !EMAIL;
  const badge = (m: Method) => last === m && [GOOGLE, GITHUB, EMAIL].filter(Boolean).length > 1 && <span className="gs-last">Last used</span>;

  if (sent !== null) {
    return (
      <div className="gs-card">
        <div className="gs-sent" role="status">
          <div className="icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18v12H3zM3 7l9 6 9-6" />
            </svg>
          </div>
          <h1 className="gs-title">Check your inbox</h1>
          <p className="gs-sub">
            We sent a sign-in link{sent ? (
              <>
                {" "}to <b style={{ color: "var(--ink)" }}>{sent}</b>
              </>
            ) : null}
            . Tap it on any device and you're in. It works once and goes stale within the hour.
          </p>
          <div className="gs-sent-actions">
            <button
              type="button"
              className="linkish"
              onClick={() => {
                setSent(null);
                setNotice(null);
                history.replaceState(null, "", location.pathname + q);
              }}
            >
              Oops, different email
            </button>
            {sent && (
              <form method="post" action="/api/auth/magic" onSubmit={() => setBusy(true)}>
                <input type="hidden" name="email" value={sent} />
                {next && <input type="hidden" name="next" value={next} />}
                <button className="linkish" disabled={busy}>
                  {busy ? "Sending…" : "Send another"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="gs-card">
      <Peeker />
      <h1 className="gs-title">Hey there</h1>
      {/* Here from a render's link: say up front that it opens only for the account that made it. */}
      <p className="gs-sub">{next?.startsWith("/a/")
        ? "Sign in to open that render. Renders are private, so it opens only for the account that made it."
        : "Sign in or make a free account in one go. No passwords, and your renders are for your eyes only."}</p>

      {notice && (
        <div className={`notice ${notice.kind}`} role={notice.kind === "err" ? "alert" : "status"}>
          {notice.text}
        </div>
      )}

      {GOOGLE && (
        <a className="gs-provider" href={`/api/auth/google${q}`} onClick={() => pend("google")}>
          <GoogleG /> Continue with Google
          {badge("google")}
        </a>
      )}
      {GITHUB && (
        <a className="gs-provider" href={`/api/auth/github${q}`} onClick={() => pend("github")}>
          <GitHubMark /> Continue with GitHub
          {badge("github")}
        </a>
      )}

      {EMAIL && (
        <>
          {(GOOGLE || GITHUB) && <div className="or">or</div>}
          <form
            method="post"
            action="/api/auth/magic"
            className="gs-form"
            onSubmit={() => {
              setBusy(true);
              // Marked Last used only once a session shows up (the nav does that), never after a failed try.
              pend("email", { email });
            }}
          >
            {badge("email")}
            {next && <input type="hidden" name="next" value={next} />}
            <label className="field">
              Email
              <input type="email" name="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className={`btn btn-block gs-submit ${GOOGLE || GITHUB ? "btn-dark" : "btn-primary"}`} disabled={busy}>
              {busy ? "Hang tight…" : "Email me a magic link"}
            </button>
          </form>
        </>
      )}

      {none && <div className="notice ok">Sign-in opens very soon. Check back in a little while.</div>}

      <p className="gs-fine">
        Carrying on means you're fine with the <Link href="/terms">terms</Link> and <Link href="/privacy">privacy</Link> notes.
      </p>
    </div>
  );
}
