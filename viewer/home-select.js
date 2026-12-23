// Picking several renders at once on home and in the Trash: which ones, and doing one thing to all of them.
// Plain data in, plain data out (no page here), so the tests run it.

// The ones picked, in the order they were picked, and the one a shift-click counts from.
export function createPicks() {
  const ids = new Set();
  let anchor = null;
  return {
    get size() { return ids.size; },
    get anchor() { return anchor; },
    has: (id) => ids.has(id),
    list: () => [...ids],
    toggle(id) { if (ids.has(id)) ids.delete(id); else ids.add(id); anchor = id; },
    add(id) { ids.add(id); anchor = id; },
    // Shift: everything between the last one picked and this one, in the order the page shows them, is picked.
    // Without a last one (or it isn't shown any more) only this one.
    range(order, id) {
      const a = anchor != null ? order.indexOf(anchor) : -1, b = order.indexOf(id);
      if (b < 0) return;
      if (a < 0) { ids.add(id); anchor = id; return; }
      for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) ids.add(x);
    },
    all(order) { for (const x of order) ids.add(x); },
    clear() { ids.clear(); anchor = null; },
    // What isn't on the page any more (deleted elsewhere, filtered out) stops being picked.
    keep(order) {
      const here = new Set(order);
      for (const x of [...ids]) if (!here.has(x)) ids.delete(x);
      if (anchor != null && !here.has(anchor)) anchor = null;
    },
  };
}

// fn on every item, a few at a time, never stopping at one that fails: {done: [{item, value}], failed: [{item, error}]},
// each in the order of items.
export async function eachOf(items, fn, at = 4) {
  const out = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { item: items[i], value: await fn(items[i]) }; } catch (error) { out[i] = { item: items[i], error }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(at, items.length) }, run));
  return { done: out.filter((x) => !("error" in x)), failed: out.filter((x) => "error" in x) };
}

// "12 renders", "1 render"; with a name for just one: "“Plan”".
export const count = (n, one = "render", many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const named = (list, one = "render") => (list.length === 1 ? `“${list[0].title}”` : count(list.length, one));

// The words after a batch: what was done, and what wasn't with the first reason. tail: " to the Trash".
export function outcome(verb, r, tail = "") {
  const all = r.done.length + r.failed.length;
  if (!r.failed.length) return { text: `${verb} ${named(r.done.map((x) => x.item))}${tail}`, error: false };
  const why = String(r.failed[0].error?.message || r.failed[0].error || "").replace(/\.$/, "");
  if (!r.done.length) return { text: `Couldn't do it for ${all === 1 ? "that one" : `any of the ${all}`}: ${why}.`, error: true };
  return { text: `${verb} ${r.done.length} of ${all}${tail}. ${r.failed.length === 1 ? "One wasn't" : `${r.failed.length} weren't`}: ${why}.`, error: true };
}
