// Picking several renders at once on Your renders and in the Trash: which ones, and one thing done to all of them.
// Plain JavaScript (the same rules as the laptop's viewer/home-select.js), so the tests run it in Node.

// Picked or not, the rest kept in their order.
export const pickToggle = (picked, id) => (picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

// Shift: everything between the last one picked and this one, in the order the page shows them. Without a last one
// that is still shown, only this one.
export function pickRange(picked, order, anchor, id) {
  const a = anchor != null ? order.indexOf(anchor) : -1, b = order.indexOf(id);
  if (b < 0) return picked;
  if (a < 0) return picked.includes(id) ? picked : [...picked, id];
  const add = order.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => !picked.includes(x));
  return [...picked, ...add];
}

// fn on every item, a few at a time, never stopping at one that fails: {done: [{item, value}], failed: [{item, error}]}.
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

// "12 renders", "1 render".
export const many = (n, one = "render", more = one + "s") => `${n} ${n === 1 ? one : more}`;

// A POST to one of the site's own routes for a render (delete, restore, purge): its JSON, or a throw with why.
export async function postFor(id, what, fetchIt = fetch) {
  const res = await fetchIt(`/api/renders/${encodeURIComponent(id)}/${what}`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
  if (!res) throw new Error("the site can't be reached");
  if (res.status === 404) throw Object.assign(new Error("it was restored or deleted somewhere else"), { gone: true });
  if (!res.ok) throw new Error("the site couldn't do it just now");
  return res.json().catch(() => ({}));
}

// The words after a batch: what was done, and what wasn't with the first reason.
export function said(verb, r, tail = "") {
  const all = r.done.length + r.failed.length;
  if (!r.failed.length) return { text: `${verb} ${many(r.done.length)}${tail}.`, error: false };
  const why = String(r.failed[0].error?.message || r.failed[0].error || "");
  if (!r.done.length) return { text: `Couldn't do it for ${all === 1 ? "that one" : `any of the ${all}`}: ${why}. Try again.`, error: true };
  return { text: `${verb} ${r.done.length} of ${all}${tail}. ${r.failed.length === 1 ? "One wasn't" : `${r.failed.length} weren't`}: ${why}.`, error: true };
}
