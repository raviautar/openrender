"use client";

// "Claude is making “Street party poster” and 3 more · Open": what his agents start while Your renders is open, one quiet
// line a job at the bottom of the page, gone 30 s after the job's last new render, or for good with ×. Open puts the
// job's renders in the tab row of the render pages (viewer/tabs.js reads the same sessionStorage) and goes to the newest;
// ⌘ or Ctrl opens it in a browser tab of its own. It asks GET /api/made, as the render pages do, so what one said the
// other doesn't say again: once as it opens, and when the list saw that something changed (moves).

import { useEffect, useRef, useState } from "react";
import { openTogether, type TabRender } from "./tabs-store.mjs";

type Made = TabRender & { agent?: string; url?: string; createdAt?: string };
type Job = { key: string; made: Made[]; until: number };

const SINCE = "or-made-since", SAID = "or-made-said", QUIET = "or-made-quiet";
const LINE_MS = 30000;
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(sessionStorage.getItem(k) || "null") as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} };

export function lineOf(made: Made[]) {
  const who = made.find((a) => a.agent)?.agent || "Your agent";
  const last = made[made.length - 1], title = `“${String(last.title || "Untitled").slice(0, 60)}”`;
  return `${who} is making ${title}${made.length > 1 ? ` and ${made.length - 1} more` : ""}`;
}

export function MadeLine({ moves = 0, onMade }: { moves?: number; onMade?: () => void }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const said = useRef<Set<string>>(new Set());
  const since = useRef<string | null>(null);
  const seen = useRef(onMade);
  seen.current = onMade;
  const ask = useRef<(() => void) | null>(null);
  useEffect(() => { if (moves) ask.current?.(); }, [moves]);

  useEffect(() => {
    since.current = read<string | null>(SINCE, null);
    said.current = new Set(read<string[]>(SAID, []));
    let stop = false, busy = false, more = false;
    const look = async () => {
      if (stop || document.hidden) return;
      if (busy) { more = true; return; }
      busy = true;
      try {
        for (let n = 0; n < 4; n++) {
          const r = await fetch(`/api/made${since.current ? `?since=${encodeURIComponent(since.current)}` : ""}`, { headers: { accept: "application/json" } }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
          if (stop || !r || typeof r.now !== "string") return;
          since.current = r.now;
          write(SINCE, r.now);
          const fresh = ((r.made || []) as Made[]).filter((a) => a && typeof a.id === "string" && !said.current.has(a.id));
          for (const a of fresh) said.current.add(a.id);
          write(SAID, [...said.current].slice(-300));
          if (fresh.length) {
            seen.current?.();
            const quiet = new Set(read<string[]>(QUIET, []));
            setJobs((list) => {
              const next = list.map((j) => ({ ...j, made: [...j.made] }));
              for (const a of fresh) {
                const key = a.session || a.id;
                if (quiet.has(key)) continue;
                let j = next.find((x) => x.key === key);
                if (!j) next.push((j = { key, made: [], until: 0 }));
                j.made.push(a);
                j.until = Date.now() + LINE_MS;
              }
              return next;
            });
          }
          if (!r.more) break;
        }
      } finally { busy = false; if (more) { more = false; look(); } }
    };
    ask.current = look;
    look();
    const tick = setInterval(() => setJobs((list) => (list.some((j) => j.until < Date.now()) ? list.filter((j) => j.until >= Date.now()) : list)), 1000);
    const shown = () => { if (!document.hidden) look(); };
    document.addEventListener("visibilitychange", shown);
    return () => { stop = true; clearInterval(tick); document.removeEventListener("visibilitychange", shown); };
  }, []);

  if (!jobs.length) return null;
  const drop = (key: string) => setJobs((list) => list.filter((j) => j.key !== key));
  return (
    <div className="app-made" role="status">
      {jobs.map((j) => (
        <div key={j.key} className="app-made-line">
          <span className="app-made-says" title={lineOf(j.made)}>{lineOf(j.made)}</span>
          <a className="app-made-open" href={j.made[j.made.length - 1].url || `/a/${encodeURIComponent(j.made[j.made.length - 1].id)}`} onClick={(e) => {
            if (e.metaKey || e.ctrlKey) return;      // a browser tab of its own; the line stays
            e.preventDefault();
            drop(j.key);
            location.href = openTogether(j.made);
          }}>Open</a>
          <button type="button" className="app-made-x" aria-label="Don't tell me about this job again" onClick={() => { write(QUIET, [...read<string[]>(QUIET, []), j.key].slice(-50)); drop(j.key); }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
          </button>
        </div>
      ))}
    </div>
  );
}
