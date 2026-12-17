"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mark } from "./Logo";
import { mainNav, productToggle } from "@/lib/site";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  const path = usePathname();
  useEffect(() => {
    setSignedIn(/(?:^|;\s*)sb-[^=]+-auth-token(?:\.0)?=/.test(document.cookie));
  }, [path]);
  return signedIn;
}

export function Nav() {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const signedIn = useSignedIn();
  const toggleRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  const activeToggle = path === "/local" ? "/local" : path === "/" ? "/" : null;

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
  }, [open]);

  useIso(() => {
    const el = toggleRef.current?.querySelector<HTMLAnchorElement>(`a[href="${activeToggle ?? "/"}"]`);
    if (el && activeToggle) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    else setPill(null);
  }, [activeToggle]);

  const primary = signedIn
    ? { href: "/renders", label: "Your renders" }
    : { href: "/signup", label: "Start free" };

  return (
    <>
      <div className="nav-shell">
        <nav className={`nav${scrolled ? " scrolled" : ""}`} aria-label="Main">
          <Link href="/" className="brand" aria-label="OpenRender home">
            <Mark />
            <span>OpenRender</span>
          </Link>
          <div className="toggle" ref={toggleRef}>
            {pill && <span className="pill" style={{ left: pill.left, width: pill.width }} />}
            {productToggle.map((l) => (
              <Link key={l.href} href={l.href} aria-current={activeToggle === l.href ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </div>
          <div className="nav-links">
            {mainNav.map((l) => (
              <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
                {l.label}
              </Link>
            ))}
          </div>
          <div className="nav-cta">
            {!signedIn && (
              <Link href="/signin" className="nav-signin">
                Sign in
              </Link>
            )}
            <Link href={primary.href} className="btn btn-primary btn-sm">
              {primary.label}
            </Link>
          </div>
          <Link href={signedIn ? "/renders" : "/signin"} className="btn btn-primary btn-sm nav-mobile-cta">
            {signedIn ? "Your renders" : "Sign in"}
          </Link>
          <button className="menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span />
            <span />
          </button>
        </nav>
      </div>
      <div className={`sheet${open ? " open" : ""}`} aria-hidden={!open}>
        {[...productToggle.map((l) => ({ ...l, label: l.label === "Hosted" ? "Hosted renders" : "Run it locally" })), ...mainNav].map((l) => (
          <Link key={l.href + l.label} href={l.href} className="big" tabIndex={open ? 0 : -1}>
            {l.label}
          </Link>
        ))}
        <div className="sheet-cta">
          <Link href={primary.href} className="btn btn-primary btn-block" tabIndex={open ? 0 : -1}>
            {primary.label}
          </Link>
          {!signedIn ? (
            <Link href="/signin" className="btn btn-ghost btn-block" tabIndex={open ? 0 : -1}>
              Sign in
            </Link>
          ) : (
            <Link href="/signout" className="btn btn-ghost btn-block" tabIndex={open ? 0 : -1}>
              Sign out
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
