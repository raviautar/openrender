"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export type MenuItem = { label: string; href?: string; danger?: boolean; run?: () => void };

// A card's ··· menu, under its button (above it when there's no room). One at a time, drawn outside the cards: a card
// moves a little under the pointer, and a menu inside it would move and be cut off with it.
// Arrows, Home and End move, Escape and Tab close it, and focus goes back to the button.
export function CardMenu({ anchor, label, items, onClose }: { anchor: HTMLElement; label: string; items: MenuItem[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  const place = useCallback(() => {
    const b = anchor.getBoundingClientRect(), m = box.current!.getBoundingClientRect();
    const below = b.bottom + 6;
    setAt({
      left: Math.max(12, Math.min(b.right - m.width, document.documentElement.clientWidth - m.width - 12)),
      top: below + m.height + 12 > window.innerHeight ? Math.max(12, b.top - m.height - 6) : below,
    });
  }, [anchor]);
  useLayoutEffect(place, [place]);
  // Once it's in place (a hidden one takes no focus).
  const placed = !!at;
  useEffect(() => { if (placed) box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true }); }, [placed]);

  useEffect(() => {
    const away = (e: Event) => { if (![box.current, scrim.current, anchor].some((el) => el?.contains(e.target as Node))) close.current(); };
    const gone = () => close.current(), wide = window.innerWidth;
    // (only as high or as low as before: a phone's keyboard going as the menu opens, after a search)
    const resized = () => { if (window.innerWidth === wide) place(); else gone(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("scroll", gone, true);   // the list scrolls inside its sheet, so on its way down
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("scroll", gone, true);
      window.removeEventListener("resize", resized);
    };
  }, [anchor, place]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[to].focus(); }
    // A link opens on Enter by itself; Space is what a menu adds.
    else if (e.key === " " && document.activeElement instanceof HTMLAnchorElement) { e.preventDefault(); document.activeElement.click(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); anchor.focus(); onClose(); }
    else if (e.key === "Tab") { anchor.focus(); onClose(); }   // and the Tab goes on from the button
  };

  return (<>
    {/* On a touch screen a tap beside the menu only closes it (list.css): it never opens the card under the finger. */}
    <div ref={scrim} className="app-scrim" onClick={onClose} />
    <div ref={box} className="app-cardmenu" role="menu" aria-label={label} onKeyDown={onKeyDown} style={at || { left: 0, top: 0, visibility: "hidden" }}>
      {items.map((it) => {
        const cls = `app-cardmenu-item${it.danger ? " app-cardmenu-danger" : ""}`;
        return it.href
          ? <a key={it.label} role="menuitem" tabIndex={-1} className={cls} href={it.href}>{it.label}</a>
          : <button key={it.label} type="button" role="menuitem" tabIndex={-1} className={cls} onClick={() => { onClose(); it.run?.(); }}>{it.label}</button>;
      })}
    </div>
  </>);
}
