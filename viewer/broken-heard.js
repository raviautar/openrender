// What the artboards, slides and dashboards of a page say went wrong in them, heard from the start: before there is a page,
// and before the panel that says it is in (broken.js).

// What the boards said: their window -> {run, errors: [{message, line?, where?}]}. Heard from the start, before there is a page.
export const heard = new WeakMap();
export const heardBy = new Set();
export function hear(source, m) {
  if (!m || m.source !== "oa-board" || typeof m.run !== "string" || (m.type !== "error" && m.type !== "ready")) return false;
  let r = heard.get(source);
  if (!r || r.run !== m.run) { if (m.type === "ready" && !r) return false; heard.set(source, (r = { run: m.run, errors: [] })); }
  if (m.type === "error") {
    const e = { message: String(m.message || "").slice(0, 500), line: Number(m.line) > 0 ? Math.round(m.line) : 0 };
    if (r.errors.length >= 20 || r.errors.some((x) => x.message === e.message && x.line === e.line)) return false;
    r.errors.push(e);
  }
  for (const f of heardBy) f();
  return true;
}
window.addEventListener("message", (ev) => { if (ev.source) hear(ev.source, ev.data); });
