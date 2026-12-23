// The quiet line after an import: what's off in the file (viewer/sheet-tidy.js), only when something is, each with one
// click to fix it, which one Undo takes back. Nothing is changed by itself. A fix that would change what a formula shows
// says so first and goes on only when asked to. The line follows the sheet while it is open (a fix, an undo, an edit),
// shows on the imported tab only, and goes when nothing is left or it is closed.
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
  let sid = null, issues = [], soon = 0;

  function render() {
    soon = 0;
    if (sid == null || sid !== G.sid || !G.model.sheets[sid]) { el.hidden = true; return; }
    issues = findIssues(G.model, sid, (r, c) => G.engine.value(sid, r, c));
    if (!issues.length) { close(); return; }
    el.innerHTML = `<span class="sx-tidy-items">${issues.map((x, i) => `<span class="it">${esc(x.text)}. <button type="button" class="text-btn" data-i="${i}">${esc(x.label)}</button></span>`).join("")}</span>
      <button type="button" class="icon-btn sx-tidy-x" aria-label="Close" data-tip="Close">${icon("x", 14)}</button>`;
    el.hidden = false;
  }
  el.addEventListener("click", async (e) => {
    if (e.target.closest(".sx-tidy-x")) { close(); return; }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const x = issues[Number(b.dataset.i)];
    if (!x || G.readOnly) return;
    const still = X.still();
    const ch = valueChanges(G.model, x.ops);
    if (ch.length) {
      const title = { repeats: x.cells.length === 1 ? "Remove the repeated row?" : `Remove ${x.cells.length} repeated rows?`, spaces: "Take the spaces off?", text: "Make them numbers?", total: "Make the total a sum?" }[x.kind];
      const yes = await confirmDialog({ title, body: `${sayChanges(ch)}: a formula reads ${x.kind === "repeats" ? "these rows" : "these cells"}.`, confirm: x.label });
      if (!yes || !still()) return;
    }
    if (!X.apply(x.ops)) return;
    X.undoToast(x.kind === "repeats" ? `Removed ${x.cells.length === 1 ? "the repeated row" : `${x.cells.length} repeated rows`}` : x.kind === "spaces" ? "Spaces taken off" : x.kind === "text" ? "Made numbers" : "The total is a sum now");
    render();
  });
  // after an import into tab s: say what's off, if anything
  function show(s) { sid = s; render(); }
  function close() { sid = null; issues = []; el.hidden = true; }
  // the sheet changed (a fix, an undo, someone's edit) or another tab shows
  function changed() { if (sid != null && !soon) soon = setTimeout(render, 120); }
  return { show, close, changed, get open() { return !el.hidden; } };
}
