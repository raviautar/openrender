"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Mark } from "./Logo";
import { Swap } from "./Swap";
import { mainNav } from "@/lib/site";

/** Reads the Supabase session cookie in the browser, so pages stay static. Returns the email when signed in. */
function readSession(): { email: string } | null {
  const jar = Object.fromEntries(
    document.cookie.split(/;\s*/).filter(Boolean).map((c) => {
      const i = c.indexOf("=");
      return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
    }),
  );
  const base = Object.keys(jar).find((k) => /^sb-.+-auth-token(\.0)?$/.test(k));
  if (!base) return null;
  const root = base.replace(/\.0$/, "");
  let raw = jar[root] ?? "";
  if (!raw) for (let n = 0; jar[`${root}.${n}`] != null; n++) raw += jar[`${root}.${n}`];
  try {
    const b64 = raw.startsWith("base64-") ? raw.slice(7) : raw;
    const json = JSON.parse(raw.startsWith("{") ? raw : atob(b64.replace(/-/g, "+").replace(/_/g, "/")));
    return { email: json?.user?.email ?? "" };
  } catch {
    return { email: "" };
  }
}

export function Nav() {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [session, setSession] = useState<{ email: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = readSession();
    setSession(s);
    // A sign-in that worked: mark its method Last used for next time.
    if (s) {
      try {
        const p = JSON.parse(sessionStorage.getItem("or-pending") || "null");
        if (p?.method) localStorage.setItem("or-last-method", p.method);
        sessionStorage.removeItem("or-pending");
      } catch {}
    }
    setOpen(false);
    setMenu(false);
  }, [path]);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    if (!menu && !open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === "Escape") {
          setMenu(false);
          setOpen(false);
        }
        return;
      }
      if (menu && menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu, open]);

  const initial = (session?.email || "?").slice(0, 1).toUpperCase();
  const tab = open ? 0 : -1;
  // On the sign-in card the card is the call to action, so the nav offers neither Sign in nor Start free there.
  const onCard = path === "/signin" || path === "/signup";

  return (
    <>
      <div className={`nav-shell${scrolled || open ? " scrolled" : ""}`}>
        <nav className="wrap nav" aria-label="Main">
          <Link href="/" className="brand" aria-label="OpenRender home">
            <Mark />
            <span>OpenRender</span>
          </Link>
          <div className="nav-links">
            {mainNav.map((l) => (
              <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </div>
          <div className="nav-cta">
            <Swap
              out={
                !onCard && (
                  <>
                    <Link href="/signin" className="nav-signin hide-sm">
                      Sign in
                    </Link>
                    <Link href="/signup" className="btn btn-primary btn-sm">
                      Start free
                    </Link>
                  </>
                )
              }
              in={
                <>
                  <Link href="/renders" className="btn btn-primary btn-sm">
                    Your renders
                  </Link>
                  <div className="acct hide-sm" ref={menuRef}>
                    <button className="avatar" aria-label="Account" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                      {initial}
                    </button>
                    {menu && (
                      <div className="acct-menu" role="menu">
                        <div className="acct-head">{session?.email || "Signed in"}</div>
                        <Link role="menuitem" href="/renders">
                          Your renders
                        </Link>
                        <Link role="menuitem" href="/connect">
                          Connect your agent
                        </Link>
                        <form method="post" action="/api/auth/signout">
                          <button role="menuitem" type="submit">
                            Sign out
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </>
              }
            />
            <button className="menu-btn" aria-label={open ? "Close menu" : "Menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <span />
              <span />
            </button>
          </div>
        </nav>
      </div>
      <div className={`sheet${open ? " open" : ""}`} aria-hidden={!open}>
        {mainNav.map((l) => (
          <Link key={l.href} href={l.href} tabIndex={tab}>
            {l.label}
          </Link>
        ))}
        <Swap
          out={
            !onCard && (
              <Link href="/signin" tabIndex={tab}>
                Sign in
              </Link>
            )
          }
          in={
            <>
              <Link href="/connect" tabIndex={tab}>
                Connect your agent
              </Link>
              <form method="post" action="/api/auth/signout">
                <button className="sheet-out" tabIndex={tab}>
                  Sign out
                </button>
              </form>
            </>
          }
        />
      </div>
    </>
  );
}
