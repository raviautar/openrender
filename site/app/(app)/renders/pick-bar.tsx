"use client";

import { useEffect, useRef, useState } from "react";
import { pickRange, pickToggle } from "./picks.mjs";

// Picking several renders: a box on each (on hover with a mouse, always once one is picked), shift for the ones between,
// Select in the ··· menu on a phone. Once one is picked, a click or tap on a render picks it instead of opening it.
export function usePicks(order: string[]) {
  const [picked, setPicked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const key = order.join(" ");
  // What isn't shown any more (deleted, filtered out) stops being picked.
  useEffect(() => {
    setPicked((p) => (p.every((id) => order.includes(id)) ? p : p.filter((id) => order.includes(id))));
    if (anchor.current && !order.includes(anchor.current)) anchor.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const clear = () => { setPicked([]); anchor.current = null; };
  // Escape lets go; ⌘A or Ctrl+A picks every one shown, while picking.
  useEffect(() => {
    if (!picked.length) return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]") || document.querySelector("dialog[open], .app-cardmenu")) return;
      if (e.key === "Escape") { e.preventDefault(); clear(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") { e.preventDefault(); setPicked([...order]); }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked.length, key]);
  return {
    picked, size: picked.length, has: (id: string) => picked.includes(id), clear,
    all: () => setPicked([...order]),
    add: (id: string) => { setPicked((p) => (p.includes(id) ? p : [...p, id])); anchor.current = id; },
    click: (id: string, shift: boolean) => {
      const from = anchor.current;
      setPicked((p) => (shift && from && order.includes(from) ? pickRange(p, order, from, id) : pickToggle(p, id)));
      if (!(shift && from && order.includes(from))) anchor.current = id;
    },
  };
}

export function PickBox({ id, label, on, onPick }: { id: string; label: string; on: boolean; onPick: (id: string, shift: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} className="app-pick" aria-label={`Select ${label}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPick(id, e.shiftKey); }}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
    </button>
  );
}

// The bar at the bottom: how many, Select all, what can be done to them, and a way to let go. Nothing until one is picked.
export function PickBar({ n, shown, onAll, onClear, children }: { n: number; shown: number; onAll: () => void; onClear: () => void; children: React.ReactNode }) {
  if (!n) return null;
  return (
    <div className="app-pickbar" role="toolbar" aria-label="Selected renders">
      <span className="app-pickbar-n">{n} selected</span>
      {n < shown && <button type="button" className="app-link" onClick={onAll}>Select all {shown}</button>}
      <span className="app-pickbar-acts">{children}</span>
      <button type="button" className="app-pickbar-x" aria-label="Clear the selection" title="Clear (Esc)" onClick={onClear}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </div>
  );
}

// A button that deletes for good asks on its first press ("Sure? ..."), and a second, separate press does it: the second
// click of a double-click isn't a yes, nor is a held Enter or Space (the key has to come up first), and leaving it takes
// the question back. When what it would delete changes while it asks (⌘A, a render gone), it asks again.
export function SureButton({ label, sure, disabled, onYes, className = "app-chip app-chip-danger-soft" }: { label: string; sure: string; disabled?: boolean; onYes: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  const armed = useRef(0);
  const fresh = useRef(false);   // a press that started on the question itself
  useEffect(() => { setAsking(false); }, [sure]);
  return asking
    ? <button type="button" className="app-chip app-chip-danger" disabled={disabled} autoFocus
        onMouseDown={(e) => { e.preventDefault(); fresh.current = true; }}
        onKeyDown={(e) => { if (e.repeat) { e.preventDefault(); return; } if (e.key === "Enter" || e.key === " ") { if (!fresh.current) e.preventDefault(); } }}
        onKeyUp={() => { fresh.current = true; }}
        onBlur={() => setAsking(false)}
        onClick={(e) => {
          // A key's click comes with detail 0; it counts only after that key came up once on the question.
          if (Date.now() - armed.current <= 500 || (e.detail === 0 && !fresh.current)) return;
          setAsking(false); onYes();
        }}>{sure}</button>
    : <button type="button" className={className} disabled={disabled} onClick={() => { armed.current = Date.now(); fresh.current = false; setAsking(true); }}>{label}</button>;
}
