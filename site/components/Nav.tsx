"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mark } from "./Logo";
import { Wave } from "./Wave";
import { Swap } from "./Swap";
import { mainNav, productToggle } from "@/lib/site";
import { AUTH_COOKIE } from "@/lib/supabase/env";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Reads the Supabase session cookie in the browser, so pages stay static. Returns the email when signed in. */
function readSession(): { email: string } | null {
  const jar = Object.fromEntries(
    document.cookie.split(/;\s*/).filter(Boolean).map((c) => {
      const i = c.indexOf("=");
      return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
    }),
  );
  const base = Object.keys(jar).find((k) => k === AUTH_COOKIE || k === `${AUTH_COOKIE}.0`);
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

/** `plain`: the landing page's bar, flat on the page with plain links, and Local as a link instead of the switch. */
export function Nav({ plain = false }: { plain?: boolean } = {}) {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [away, setAway] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [session, setSession] = useState<{ email: string } | null>(null);
  const toggleRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [sheetTop, setSheetTop] = useState(76);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  const activeToggle = path === "/local" ? "/local" : path === "/" ? "/" : null;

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
  }, [path]);

  useEffect(() => {
    let last = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      if (Math.abs(y - last) > 6) {
        setAway(y > last && y > 160);
        last = y;
      }
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    setOpen(false);
    setMenu(false);
  }, [path]);

  // The page behind the open menu stays put; a window made wide enough for the links closes it.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement, was = root.style.overflow;
    const wide = window.matchMedia("(min-width: 861px)"), shut = () => { if (wide.matches) setOpen(false); };
    root.style.overflow = "hidden";
    wide.addEventListener("change", shut);
    return () => { root.style.overflow = was; wide.removeEventListener("change", shut); };
  }, [open]);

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

  useIso(() => {
    const el = toggleRef.current?.querySelector<HTMLAnchorElement>(`a[href="${activeToggle ?? "/"}"]`);
    if (el && activeToggle) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    else setPill(null);
  }, [activeToggle]);

  const initial = (session?.email || "?").slice(0, 1).toUpperCase();
  // On the sign-in card the card is the call to action, so the nav offers neither Sign in nor Start free there.
  const onCard = path === "/signin" || path === "/signup";

  return (
    <>
      <div className={`nav-shell${plain ? " nav-plain" : ""}${away && !open ? " away" : ""}`}>
        <nav ref={navRef} className={`nav${scrolled ? " scrolled" : ""}`} aria-label="Main">
          <Link href="/" className="brand" aria-label="OpenRender home">
            <Mark />
            <span>OpenRender</span>
          </Link>
          {!plain && <div className={`toggle${activeToggle ? "" : " none"}`} ref={toggleRef}>
            {pill && <span className="pill" style={{ left: pill.left, width: pill.width }} />}
            {productToggle.map((l) => (
              <Link key={l.href} href={l.href} aria-current={activeToggle === l.href ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </div>}
          <div className="nav-links">
            {(plain ? [...mainNav, { label: "Run it locally", href: "/local" }] : mainNav).map((l) => (
              <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
                <Wave>{l.label}</Wave>
              </Link>
            ))}
          </div>
          <div className="nav-cta">
            <Swap out={!onCard && <>
                <Link href="/signin" className="nav-signin">
                  <Wave>Sign in</Wave>
                </Link>
                <Link href="/signup" className="btn btn-primary btn-sm">
                  <Wave>Start free</Wave>
                </Link>
              </>} in={<>
                <Link href="/renders" className="btn btn-primary btn-sm">
                  <Wave>Your renders</Wave>
                </Link>
                <div className="acct" ref={menuRef}>
                  <button className="avatar" aria-label="Account" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                    {initial}
                  </button>
                  {menu && (
                    <div className="acct-menu" role="menu">
                      <div className="acct-head">
                        <span className="avatar static">{initial}</span>
                        <span className="acct-email">{session?.email || "Signed in"}</span>
                      </div>
                      <Link role="menuitem" href="/renders">
                        Your renders
                      </Link>
                      <Link role="menuitem" href="/connect">
                        Connect your agent
                      </Link>
                      <Link role="menuitem" href="/data-controls">
                        Your data
                      </Link>
                      <form method="post" action="/api/auth/signout">
                        <button role="menuitem" type="submit">
                          Sign out
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </>} />
          </div>
          <Swap
            out={
              !onCard && (
                <Link href="/signup" className="btn btn-primary btn-sm nav-mobile-cta">
                  Start free
                </Link>
              )
            }
            in={
              <Link href="/renders" className="btn btn-primary btn-sm nav-mobile-cta">
                Your renders
              </Link>
            }
          />
          <button className="menu-btn" aria-label={open ? "Close menu" : "Menu"} aria-expanded={open} onClick={() => {
              if (navRef.current) setSheetTop(navRef.current.getBoundingClientRect().bottom + 8);
              setOpen((o) => !o);
            }}>
            <span />
            <span />
          </button>
        </nav>
      </div>
      <div className={`sheet-scrim${open ? " open" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <div className={`sheet${open ? " open" : ""}`} aria-hidden={!open} style={{ top: sheetTop, maxHeight: `calc(100dvh - ${sheetTop + 12}px)` }}
        onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
        {[{ label: "Hosted renders", href: "/" }, { label: "Run it locally", href: "/local" }, ...mainNav].map((l) => (
          <Link key={l.href} href={l.href} className="big" tabIndex={open ? 0 : -1}>
            {l.label}
          </Link>
        ))}
        <div className="sheet-cta">
          <Swap out={!onCard && <>
              <Link href="/signup" className="btn btn-primary btn-block" tabIndex={open ? 0 : -1}>
                Start free
              </Link>
              <Link href="/signin" className="btn btn-ghost btn-block" tabIndex={open ? 0 : -1}>
                Sign in
              </Link>
            </>} in={<>
              <Link href="/renders" className="btn btn-primary btn-block" tabIndex={open ? 0 : -1}>
                Your renders
              </Link>
              <Link href="/connect" className="btn btn-ghost btn-block" tabIndex={open ? 0 : -1}>
                Connect your agent
              </Link>
              <form method="post" action="/api/auth/signout">
                <button className="btn btn-ghost btn-block" tabIndex={open ? 0 : -1}>
                  Sign out
                </button>
              </form>
            </>} />
        </div>
      </div>
    </>
  );
}
