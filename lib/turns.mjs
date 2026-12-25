// Turns for work that many people share in one process and that may take a while (an address a sheet fills from): so many
// at once for everybody and so many of one person's, so many waiting. The turns go round by person: the next free one is
// for whoever of those waiting had one longest ago, not for the one who asked for the most. A wait ends by itself.
import { StoreError } from "./store.mjs";

// all, mine: at once, for everybody and for one person; allWaiting, mineWaiting: waiting; wait: how long, in ms (a
// function is asked each time); full, late: what is said to one too many, and to one whose turn didn't come.
// Gives take(who) -> what ends the turn, once. who: one object for each person.
export function turns({ all, mine = all, allWaiting = Infinity, mineWaiting = allWaiting, wait, full, late }) {
  const waiting = [], people = new WeakMap();
  let now = 0, nth = 0;
  const of = (who) => { let p = people.get(who); if (!p) people.set(who, p = { now: 0, last: 0 }); return p; };
  const room = (p) => p.now < mine && now < all;
  const start = (p) => {
    p.now++; now++; p.last = ++nth;
    let over = false;
    return () => { if (over) return; over = true; p.now--; now--; next(); };
  };
  function next() {
    for (;;) {
      const x = waiting.filter((y) => room(y.p)).sort((a, b) => a.p.last - b.p.last)[0];      // (one person's own: in the order they asked)
      if (!x) return;
      waiting.splice(waiting.indexOf(x), 1); clearTimeout(x.timer);
      x.go(start(x.p));
    }
  }
  const crowded = (who) => waiting.length >= allWaiting || waiting.filter((x) => x.p === of(who)).length >= mineWaiting;
  function take(who) {
    const p = of(who);
    if (room(p)) return Promise.resolve(start(p));
    if (crowded(who)) return Promise.reject(Object.assign(new StoreError(429, full), { turn: "full" }));
    return new Promise((go, no) => {
      const x = { p, go };
      x.timer = setTimeout(() => { waiting.splice(waiting.indexOf(x), 1); no(Object.assign(new StoreError(429, late), { turn: "late" })); }, typeof wait === "function" ? wait() : wait);
      waiting.push(x);
    });
  }
  return { take, async run(who, fn) { const end = await take(who); try { return await fn(); } finally { end(); } } };
}
