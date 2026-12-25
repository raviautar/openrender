// What an open page on the hosted site has read of its render, by the render's revision.
//
// The site has no event stream. Every few seconds it says which revision the render is at (viewer/ui.js onEvents), and
// every answer about the render says which revision it was made on and which it left ("x-openrender-rev: 41-42",
// site/lib/supabase/host.mjs). So the page knows its own saves from everybody else's, and reads the render again only when
// somebody else wrote: an agent, or the same person in another window.
//
//   const known = knowing();
//   known.answered("41-42")   an answer to this page's own request -> whether it saved something
//   known.has(42)             nothing at revision 42 is news here
//   known.read(42)            everything was read, after the site said 42
//
// The same hello names the person's other renders that changed last, {id: its time}: what this one draws from may be one.
//
//   const news = newsOf();
//   news({a: "…", b: "…"})    -> {changed: [ids changed since the last time], made: one may be new}
export function knowing() {
  let at = null;
  const steps = new Map();        // revisions this page's own saves went from and to, not yet joined to what it knows
  const join = () => { while (steps.has(at)) { const to = steps.get(at); steps.delete(at); at = to; } };
  return {
    answered(says) {
      const m = /^(\d+)-(\d+)$/.exec(says || "");
      if (!m || Number(m[2]) <= Number(m[1])) return false;
      steps.set(Number(m[1]), Number(m[2]));
      if (steps.size > 500) steps.delete(steps.keys().next().value);
      join();
      return true;
    },
    has: (rev) => at != null && Number.isInteger(rev) && rev <= at,
    read(rev) {
      if (!Number.isInteger(rev) || (at != null && rev <= at)) return;
      at = rev;
      for (const from of steps.keys()) if (from < at) steps.delete(from);
      join();
    },
  };
}

export function newsOf() {
  let was = null;
  return (now) => {
    const had = was;
    was = now;
    if (!had) return { changed: [], made: true };
    // (one that moved up because another was deleted didn't change: its time is an old one)
    const last = Object.values(had).sort().at(-1) || "", changed = Object.keys(now).filter((id) => now[id] > last);
    return { changed, made: changed.some((id) => !(id in had)) };
  };
}
