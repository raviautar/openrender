// OpenRender: what a page couldn't save stays in this browser when the page is closed, for the next visit: words typed
// in a dashboard, a new title. (An editor that sends its edits by the save queue has its own: save-queue.js.)
//
//   const here = leftHere("oa-dash-words:abc")
//   here.keep(value)       this window's, over what it kept before; null once it is saved
//   await here.take(fn)    what windows that are gone left, the oldest first: fn(value, at), and it goes once fn is done.
//                          One fn throws on stays for the next visit. (Also what is kept under the bare name, by a page
//                          that has one place for all its windows.)

export function leftHere(name, mine = Math.random().toString(36).slice(2, 10)) {
  const slot = `${name}:${mine}`, locks = globalThis.navigator?.locks;
  let held = false;
  // a window that is open holds a lock of that name: what it keeps isn't left
  const hold = () => { if (!held && locks) { held = true; locks.request(slot, () => new Promise(() => {})).catch(() => {}); } };
  return {
    keep(value) {
      try {
        if (value == null) { if (held || !locks) localStorage.removeItem(slot); return true; }
        hold();
        localStorage.setItem(slot, JSON.stringify({ at: Date.now(), value }));
        return true;
      } catch { return false; }
    },
    async take(fn) {
      const names = [], found = [];
      try {
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== slot && (k === name || k?.startsWith(`${name}:`))) names.push(k); }
        // nothing kept: nothing to wait for (the browser that takes a render's picture gets no answer about the locks)
        if (!names.length) return;
        const open = new Set(locks ? (await locks.query()).held.map((l) => l.name) : []);
        for (const k of names) if (!open.has(k)) try { const raw = localStorage.getItem(k), v = JSON.parse(raw); found.push({ k, raw, at: v.at, value: k === name ? v : v.value }); } catch { /* not ours */ }
      } catch { return; }
      for (const { k, raw, at, value } of found.sort((a, b) => a.at - b.at)) {
        const one = async (lock) => {
          if (!lock || localStorage.getItem(k) !== raw) return;      // (another window has it in hand, or had)
          try { await fn(value, at); localStorage.removeItem(k); } catch (e) { console.error(e); }
        };
        await (locks ? locks.request(k, { ifAvailable: true }, one) : one(true));
      }
    },
  };
}
