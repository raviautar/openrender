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
// body: what the route is told too (a purge: {deletedAt}, when the render shown went in the Trash).
export async function postFor(id, what, fetchIt = fetch, body = null) {
  const res = await fetchIt(`/api/renders/${encodeURIComponent(id)}/${what}`, {
    method: "POST", headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  if (!res) throw new Error("the site can't be reached");
  if (res.status === 404) throw Object.assign(new Error(what === "purge" ? "it was put back in the Trash or restored meanwhile" : "it was restored or deleted somewhere else"), { gone: true });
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

// After deleting for good, what is true now, read from the Trash again rather than from the answers alone (an answer lost
// on the way, or one that failed after the render had already left the Trash, would say the wrong thing):
//   an answer yes: deleted; a 404 (gone: true) and not in the Trash: restored somewhere else, not deleted; still in the
//   Trash: still there, by name (put back in since, or it failed); no answer and not in the Trash: deleted all the same.
// And, for Empty trash, how many came in meanwhile and stay. now: the ids in the Trash now, null when it couldn't be read.
export function afterGood(asked, now, answers, { all = false } = {}) {
  const name = (r) => `“${r.title || "Untitled"}”`;
  if (!now) return said("Deleted", answers, " for good");
  const here = new Set(now), failed = new Map(answers.failed.map((x) => [x.item.id, x.error]));
  const still = asked.filter((r) => here.has(r.id));
  const restored = asked.filter((r) => !here.has(r.id) && failed.get(r.id)?.gone);
  const gone = asked.length - still.length - restored.length;
  const came = all ? now.filter((id) => !asked.some((r) => r.id === id)).length : 0;
  const parts = [gone ? `Deleted ${many(gone)} for good.` : "Nothing was deleted."];
  if (still.length) {
    const why = still.map((r) => failed.get(r.id)).find(Boolean);
    parts.push(`${still.length === 1 ? `${name(still[0])} is` : still.length <= 3 ? `${still.map(name).join(", ")} are` : `${still.length} are`} still in the Trash${why ? ` (${why.message || why})` : ""}.`);
  }
  if (restored.length) parts.push(`${restored.length === 1 ? `${name(restored[0])} was` : `${restored.length} were`} restored somewhere else meanwhile and ${restored.length === 1 ? "is" : "are"} in Your renders.`);
  if (came) parts.push(`${came === 1 ? "One render" : `${came} renders`} put in the Trash meanwhile ${came === 1 ? "stays" : "stay"}.`);
  return { text: parts.join(" "), error: still.length > 0 && still.some((r) => failed.has(r.id) && !failed.get(r.id)?.gone) };
}
