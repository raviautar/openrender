// The quiet line after an import: what's off in the file (viewer/sheet-tidy.js), only when something is, each with one
// click to fix it, which one Undo takes back. Nothing is changed by itself. A fix that would change what a formula shows
// says so first and goes on only when asked to, and so does one that changes a typed total or leaves one wrong. The line
// follows the sheet while it is open (a fix, an undo, an edit), on every tab the file brought, hides while nothing is
// left (an undo brings it back), and goes when it is closed.
// What a fix changed stays to be seen: "Changed:" in the line says what and where (a click on a cell goes there), and a
// quiet mark sits in the corner of each cell changed, until the line is closed. A fix undone is no longer said.
import { esc, icon, toast, confirmDialog } from "./ui.js";
import { issueSteps } from "./sheet-tidy.js";
import { addr, parseAddr } from "./sheet-formula.js";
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
  // the fixes made: {sid, kind, key (its issue's cells, to know it again when undone), text, at: ["D7", ...]}
  let done = [];
  const keyOf = (x) => `${x.kind}:${(x.cells || []).join(",")}`;
  // the cells a fix changed, marked in the grid: "r,c" of the tab shown
  G.tidyMarks = () => done.filter((d) => d.sid === G.sid).flatMap((d) => d.at.map(parseAddr).filter(Boolean).map((p) => [p.r, p.c]));
  const list = (a) => (a.length <= 4 ? a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : `${a.slice(0, 3).join(", ")} and ${a.length - 3} more`);
  const cellsOf = (at) => at.map((a) => `<button type="button" class="text-btn sx-tidy-at" data-at="${esc(a)}">${esc(a)}</button>`);
  // what a fix changed, in words, and the cells it changed (said where they are now)
  function doneOf(x, pick) {
    const at = x.kind === "repeats" ? [] : x.cells.map(String);
    const words = x.kind === "repeats" ? `removed ${x.cells.length === 1 ? `row ${x.cells[0] + 1}, a repeat` : `rows ${list(x.cells.map((r) => String(r + 1)))}, repeats`}`
      : x.kind === "spaces" ? "took the spaces off" : x.kind === "text" ? "made numbers of" : x.kind === "names" ? "wrote one way" : x.kind === "dates" ? "made dates of"
      : x.kind === "twoways" ? `read ${pick.label.includes("thousands") ? "as thousands" : "as decimals"}` : null;
    return { at, words, ...(x.kind === "total" ? { after: at.length === 1 ? "is a sum now" : "are sums now" } : {}), ...(x.kind === "repeats" ? { rows: x.cells.slice().sort((a, b) => a - b) } : {}) };
  }
  const htmlOf = (d) => (!d.at.length ? esc(d.words) : d.after ? `${list(cellsOf(d.at))} ${esc(d.after)}` : `${esc(d.words)} ${list(cellsOf(d.at))}`);

  // What's off, looked for in pieces of a few milliseconds, so typing in a sheet of 40,000 rows goes on meanwhile; a change
  // starts it anew, after a moment without one. A small sheet is done in the first piece.
  let turn = 0;
  function render() {
    soon = 0;
    const sid = G.sid, mine = ++turn;
    if (!sids.has(sid) || !G.model.sheets[sid]) { issues = []; el.hidden = true; X.grid?.schedule(); return; }
    const steps = issueSteps(G.model, sid, (r, c) => G.engine.value(sid, r, c), { locale: G.model.book?.locale });
    const go = (ms) => {
      const until = performance.now() + ms;
      for (;;) {
        const x = steps.next();
        if (x.done) { found(sid, x.value); return; }
        if (performance.now() >= until) break;
      }
      setTimeout(() => { if (mine === turn && G.sid === sid && G.model.sheets[sid]) go(12); });
    };
    go(60);
  }
  function found(sid, list) {
    issues = list;
    // a fix whose issue is there again was undone
    const again = new Set(issues.map(keyOf));
    for (const u of done.filter((d) => d.sid === sid && d.rows && again.has(d.key))) for (const d of done) if (d.sid === sid) d.at = d.at.map((a) => { const p = parseAddr(a); if (!p) return a; let r = p.r; for (const q of u.rows) if (q <= r) r++; return addr(r, p.c); });
    done = done.filter((d) => d.sid !== sid || !again.has(d.key));
    const mine = done.filter((d) => d.sid === sid);
    X.grid?.schedule();
    if (!issues.length && !mine.length) { el.hidden = true; return; }
    const buttons = (x, i) => (x.choices || [x]).map((c, k) => `<button type="button" class="text-btn" data-i="${i}" data-k="${k}">${esc(c.label)}</button>`).join(" ");
    const changed = mine.length ? `<span class="it sx-tidy-done">Changed: ${mine.map(htmlOf).join("; ")}.</span>` : "";
    el.innerHTML = `<span class="sx-tidy-items">${issues.map((x, i) => `<span class="it">${esc(x.text)}. ${buttons(x, i)}</span>`).join("")}${changed}</span>
      <button type="button" class="icon-btn sx-tidy-x" aria-label="Close" data-tip="Close">${icon("x", 14)}</button>`;
    el.hidden = false;
  }
  el.addEventListener("click", async (e) => {
    if (e.target.closest(".sx-tidy-x")) { close(); return; }
    const go = e.target.closest("[data-at]");
    if (go) { X.goTo(go.dataset.at); return; }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const x = issues[Number(b.dataset.i)], pick = x?.choices ? x.choices[Number(b.dataset.k)] : x;
    if (!x || !pick || G.readOnly) return;
    const still = X.still();
    const ch = valueChanges(G.model, pick.ops, G.engine), said = [ch.length ? `${sayChanges(ch)}: a formula reads ${x.kind === "repeats" ? "these rows" : "these cells"}` : "", x.warn || ""].filter(Boolean);
    if (said.length) {
      const title = { repeats: x.cells.length === 1 ? "Remove the repeated row?" : `Remove ${x.cells.length} repeated rows?`, spaces: "Take the spaces off?", text: "Make them numbers?", total: "Make the total a sum?", twoways: `${pick.label}?`, names: "Write the names one way?", dates: x.cells.length === 1 ? "Make it a date?" : "Make them dates?" }[x.kind];
      const yes = await confirmDialog({ title, body: `${said.join(". ")}.`, confirm: pick.label });
      X.focus?.();
      if (!yes || !still()) return;
    }
    const sid = G.sid;
    if (!X.apply(pick.ops)) return;
    // the cells marked before move up with rows taken out above them
    if (x.kind === "repeats") for (const d of done) if (d.sid === sid) d.at = d.at.map((a) => { const p = parseAddr(a); return p ? addr(p.r - x.cells.filter((r) => r < p.r).length, p.c) : a; });
    done.push({ sid, kind: x.kind, key: keyOf(x), ...doneOf(x, pick) });
    X.undoToast(x.kind === "repeats" ? `Removed ${x.cells.length === 1 ? "the repeated row" : `${x.cells.length} repeated rows`}` : x.kind === "spaces" ? "Spaces taken off" : x.kind === "text" ? "Made numbers" : x.kind === "twoways" ? `Read as ${pick.label.includes("thousands") ? "thousands" : "decimals"}` : x.kind === "names" ? "Names written one way" : x.kind === "dates" ? (x.cells.length === 1 ? "Made a date" : "Made dates") : "The total is a sum now");
    render();
  });
  // after an import into these tabs: say what's off on the one shown, if anything
  function show(list) { sids = new Set([].concat(list)); render(); }
  function close() { turn++; sids = new Set(); issues = []; done = []; el.hidden = true; X.grid?.schedule(); }
  // the sheet changed (a fix, an undo, someone's edit) or another tab shows
  function changed() { if (!sids.size) return; const big = (G.engine.bounds(G.sid)?.rows || 0) > 5000; turn++; if (big) { clearTimeout(soon); soon = 0; } if (!soon) soon = setTimeout(render, big ? 700 : 120); }
  return { show, close, changed, get open() { return !el.hidden; } };
}
