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

export const LOOK_EVERY = 12000;   // ms between looks while the page is shown
export const AFTER_CHANGE = 3000;  // ms after a change made here before a look, so the server has it first
