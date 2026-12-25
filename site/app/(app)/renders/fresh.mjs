// The home page looks at the server again when it is shown or comes back into focus, and every little while it stays
// shown, so a render an agent made appears without a reload (plain JavaScript so the tests run it in Node).

// The list the server gave, without the renders this page has just sent to the Trash (the server may not have them
// there yet), reusing the cards that didn't change so nothing on screen moves for nothing. The same list when nothing
// changed at all.
export function freshList(list, fresh, gone) {
  const was = new Map(list.map((r) => [r.id, r]));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const next = fresh.filter((r) => !gone.has(r.id)).map((r) => (was.has(r.id) && same(was.get(r.id), r) ? was.get(r.id) : r));
  return next.length === list.length && next.every((r, i) => r === list[i]) ? list : next;
}

// ms till the next look while the page is shown, when nothing has changed for this long.
export const lookIn = (quiet) => (quiet < 2 * 60e3 ? 5000 : quiet < 15 * 60e3 ? 10000 : 20000);
export const AFTER_CHANGE = 3000;  // ms after a change made here before a look, so the server has it first

// A render renamed here keeps the times it had, so the order (and the card under the pointer) doesn't change: the
// database moves its updatedAt on a new name. A real change to it afterwards (an edit, an agent) lets go, as on the
// laptop's home (viewer/home.js keepPlace). held: id -> {updatedAt, openedAt, at}, let go of here.
export function keepPlaces(fresh, held, slack = 5000) {
  if (!held.size) return fresh;
  return fresh.map((r) => {
    const h = held.get(r.id);
    if (!h) return r;
    if ((Date.parse(r.updatedAt || 0) || 0) > h.at + slack) { held.delete(r.id); return r; }
    return { ...r, updatedAt: h.updatedAt, openedAt: h.openedAt ?? r.openedAt ?? null };
  });
}

// What the server's list has that the one shown hasn't: renders new to it, and ones changed since (an agent's).
export function newsOf(list, next, gone = new Set()) {
  const was = new Map(list.map((r) => [r.id, r]));
  let added = 0, changed = 0;
  for (const r of next) {
    if (gone.has(r.id)) continue;
    const w = was.get(r.id);
    if (!w) added++;
    else if (w.updatedAt !== r.updatedAt || w.title !== r.title) changed++;
  }
  return { added, changed, gone: list.filter((r) => !next.some((x) => x.id === r.id)).length };
}

// While he is at work in the list (scrolled down, some picked, a menu open, renaming, the filters open) what the
// server has new waits behind one button, so nothing moves under him; at the top with nothing in hand it comes in.
export const STILL_BELOW = 120;   // px scrolled: further down, the list holds still
