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

// After deleting for good, what is true now, read from the Trash again (the list after refresh) rather than from the
// answers alone: an answer lost on the way, or a failure after part of it went, would say the wrong thing. Each asked
// about is gone (deleted; or restored elsewhere, when its answer said it wasn't there and it isn't back in the Trash), or
// still there, by name. For Empty trash, how many came in meanwhile and stay (one restored and deleted again counts so).
// now: the Trash's entries now; key: what tells an entry apart.
export function afterGood(asked, now, answers, { all = false, key = (x) => x.trashId } = {}) {
  const nowKeys = now.map(key), here = new Set(nowKeys), back = new Set(now.map((x) => x.id));
  const failed = new Map(answers.failed.map((x) => [key(x.item), x.error]));
  const notThere = (x) => /isn't here any more|isn't in the trash|not in the trash|no artifact/i.test(String(failed.get(key(x))?.message || ""));
  const still = asked.filter((x) => here.has(key(x)));
  const elsewhere = asked.filter((x) => !here.has(key(x)) && notThere(x) && !back.has(x.id));
  const again = asked.filter((x) => !here.has(key(x)) && notThere(x) && back.has(x.id));
  const gone = asked.length - still.length - elsewhere.length - again.length;
  const came = nowKeys.filter((k) => !asked.some((x) => key(x) === k)).length;
  const parts = [gone ? `Deleted ${count(gone)} for good.` : "Nothing was deleted."];
  if (still.length) {
    const why = still.map((x) => failed.get(key(x))).find(Boolean);
    parts.push(`${still.length <= 3 ? still.map((x) => `“${x.title}”`).join(", ") : count(still.length)} ${still.length === 1 ? "is" : "are"} still in the Trash${why ? ` (${String(why.message || why).replace(/\.$/, "")})` : ""}.`);
  }
  if (elsewhere.length) parts.push(`${elsewhere.length === 1 ? `“${elsewhere[0].title}” was` : `${elsewhere.length} were`} restored somewhere else meanwhile.`);
  if (all && came) parts.push(`${came === 1 ? "One render" : `${came} renders`} put in the Trash meanwhile ${came === 1 ? "stays" : "stay"}.`);
  else if (again.length) parts.push(`${again.length === 1 ? `“${again[0].title}” was` : `${again.length} were`} put back in the Trash meanwhile and ${again.length === 1 ? "stays" : "stay"}.`);
  return { text: parts.join(" "), error: still.length > 0 };
}
