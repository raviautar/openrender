// The quiet line after an import: what's off in the file (viewer/sheet-tidy.js), only when something is, each with one
// click to fix it, which one Undo takes back. Nothing is changed by itself. A fix that would change what a formula shows
// says so first and goes on only when asked to, and so does one that changes a typed total or leaves one wrong. The line
// follows the sheet while it is open (a fix, an undo, an edit), on every tab the file brought, hides while nothing is
// left (an undo brings it back), and goes when it is closed.
import { esc, icon, toast, confirmDialog } from "./ui.js";
import { findIssues } from "./sheet-tidy.js";
import { valueChanges, sayChanges } from "./sheet-sort.js";

export function createTidyLine(X) {
  const { G } = X;
  const el = document.createElement("div");
  el.className = "sx-tidy";
  el.hidden = true;
  el.setAttribute("role", "status");
  el.setAttribute("aria-label", "What's off in the file");
  document.body.append(el);
  let sids = new Set(), issues = [], soon = 0;

  function render() {
    soon = 0;
    const sid = G.sid;
    if (!sids.has(sid) || !G.model.sheets[sid]) { issues = []; el.hidden = true; return; }
    issues = findIssues(G.model, sid, (r, c) => G.engine.value(sid, r, c), { locale: G.model.book?.locale });
    if (!issues.length) { el.hidden = true; return; }
    const buttons = (x, i) => (x.choices || [x]).map((c, k) => `<button type="button" class="text-btn" data-i="${i}" data-k="${k}">${esc(c.label)}</button>`).join(" ");
    el.innerHTML = `<span class="sx-tidy-items">${issues.map((x, i) => `<span class="it">${esc(x.text)}. ${buttons(x, i)}</span>`).join("")}</span>
      <button type="button" class="icon-btn sx-tidy-x" aria-label="Close" data-tip="Close">${icon("x", 14)}</button>`;
    el.hidden = false;
  }
  el.addEventListener("click", async (e) => {
    if (e.target.closest(".sx-tidy-x")) { close(); return; }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const x = issues[Number(b.dataset.i)], pick = x?.choices ? x.choices[Number(b.dataset.k)] : x;
    if (!x || !pick || G.readOnly) return;
    const still = X.still();
    const ch = valueChanges(G.model, pick.ops), said = [ch.length ? `${sayChanges(ch)}: a formula reads ${x.kind === "repeats" ? "these rows" : "these cells"}` : "", x.warn || ""].filter(Boolean);
    if (said.length) {
      const title = { repeats: x.cells.length === 1 ? "Remove the repeated row?" : `Remove ${x.cells.length} repeated rows?`, spaces: "Take the spaces off?", text: "Make them numbers?", total: "Make the total a sum?", twoways: `${pick.label}?` }[x.kind];
      const yes = await confirmDialog({ title, body: `${said.join(". ")}.`, confirm: pick.label });
      X.focus?.();
      if (!yes || !still()) return;
    }
    if (!X.apply(pick.ops)) return;
    X.undoToast(x.kind === "repeats" ? `Removed ${x.cells.length === 1 ? "the repeated row" : `${x.cells.length} repeated rows`}` : x.kind === "spaces" ? "Spaces taken off" : x.kind === "text" ? "Made numbers" : x.kind === "twoways" ? `Read as ${pick.label.includes("thousands") ? "thousands" : "decimals"}` : "The total is a sum now");
    render();
  });
  // after an import into these tabs: say what's off on the one shown, if anything
  function show(list) { sids = new Set([].concat(list)); render(); }
  function close() { sids = new Set(); issues = []; el.hidden = true; }
  // the sheet changed (a fix, an undo, someone's edit) or another tab shows
  function changed() { if (sids.size && !soon) soon = setTimeout(render, 120); }
  return { show, close, changed, get open() { return !el.hidden; } };
}
