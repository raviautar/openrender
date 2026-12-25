// OpenRender: a dashboard with nothing drawn on it yet, and how it starts without an agent: from a file, which becomes a
// sheet of its own, from a sheet that is there, or from a file that was added under Sources. The server draws the page
// (lib/turn-into.mjs start). Loaded only for such a page (viewer/dash.js showStart).

import { esc, toast, api, openMenu, relTime } from "./ui.js";
import { importFile, isSheetFile, whyNot } from "./design-files.js";

const MOST = 40;      // sheets in the menu, the newest first

// ask: {id, now() -> the dashboard's docs, post(path, body), catchUp()}
export function dashStart({ id, now, post, catchUp }) {
  let busy = false;
  const alone = async (fn) => { if (busy) return; busy = true; try { await fn(); } catch (e) { toast(e.message, { error: true, ms: 8000 }); } busy = false; };

  // What was there comes back; the sheet stays, it is a render of its own by now.
  async function draw(sheet, { drop = null, made = false } = {}) {
    const was = JSON.parse(JSON.stringify({ files: now().files, datasets: now().datasets || {} }));
    const r = await post("start", { artifact: sheet, ...(drop ? { drop } : {}) });
    await catchUp();
    const undo = () => alone(async () => {
      const cur = now(), gone = (k, a, b) => Object.keys(a || {}).filter((x) => !(x in b)).map((x) => ({ op: "delete", path: `${k}/${x}` }));
      await post("write", { writes: [...Object.entries(was.files).map(([k, t]) => ({ op: "set", path: `files/${k}`, data: { text: t?.text ?? t } })), ...gone("files", cur.files, was.files),
        ...(drop ? [{ op: "set", path: `datasets/${drop}`, data: was.datasets[drop] }] : []), ...gone("datasets", cur.datasets, was.datasets), { op: "set", path: "dash/params", data: {} }] });
      if (r.title) await api.patch(id, { title: "Untitled dashboard" });
      await catchUp();
    });
    toast(`Drawn from “${r.sheet}”${made ? ", now a sheet in your files" : ""}. Change the sheet and this page follows.`, { ms: 12000, action: { label: "Undo", onClick: undo } });
  }
  async function file(f, drop = null) {
    if (!isSheetFile(f)) { toast(whyNot(f) ? `${f.name} can't be used: ${whyNot(f)}.` : `A dashboard starts from a CSV, TSV or Excel file (.xlsx), and ${f.name} is none.`, { error: true, ms: 9000 }); return; }
    const r = await importFile(f, { stay: true });      // it says itself why one doesn't come in
    if (r?.type === "sheet") await draw(r.id, { drop, made: true });
  }
  function pick() {
    const inp = document.createElement("input");
    Object.assign(inp, { type: "file", accept: ".csv,.tsv,.xlsx", hidden: true });
    inp.setAttribute("aria-label", "A file to start from");
    inp.addEventListener("change", () => { inp.remove(); if (inp.files[0]) alone(() => file(inp.files[0])); });
    inp.addEventListener("cancel", () => inp.remove());
    document.body.append(inp);
    inp.click();
  }
  async function sheets(btn) {
    const all = (await api.list()).filter((a) => a.type === "sheet" && !a.archivedAt).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, MOST);
    if (!all.length) { toast("You have no sheets yet. Start from a file, or make a sheet first."); return; }
    openMenu(btn, [{ head: "Start from a sheet" }, ...all.map((a) => ({ label: a.title, hint: relTime(a.updatedAt), onSelect: () => alone(() => draw(a.id)) }))]);
  }
  // A file added under Sources: its rows as the server reads them, so a JSON file goes the same way.
  const added = (key) => alone(async () => {
    const res = await fetch(`/api/artifacts/${encodeURIComponent(id)}/dash/source/${encodeURIComponent(key)}?format=csv`);
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "The file couldn't be read");
    await file(new File([await res.blob()], `${(now().datasets[key]?.title || key).replace(/[\\/:*?"<>|]+/g, "_")}.csv`, { type: "text/csv" }), key);
  });

  const el = document.createElement("div");
  el.className = "dx-version dx-oldbar dx-startbar";
  function show() {
    const src = Object.entries(now().datasets || {}).filter(([, d]) => d?.source?.kind === "file"), name = src.length === 1 ? src[0][1].title || src[0][0] : "";
    const html = src.length
      ? `<span role="status">${name ? `<b>${esc(name)}</b> is added` : `<b>${src.length} files</b> are added`}, and not drawn yet.</span><button type="button" class="btn primary dx-draw">${name ? "Draw it" : "Draw one"}</button>`
      : `<span>Start from your numbers:</span><button type="button" class="btn dx-from-sheet" aria-haspopup="menu">A sheet</button><button type="button" class="btn primary dx-from-file">A file</button>`;
    if (el.said === html) return;
    el.innerHTML = el.said = html;
    el.querySelector(".dx-from-file")?.addEventListener("click", pick);
    el.querySelector(".dx-from-sheet")?.addEventListener("click", (e) => { const b = e.currentTarget; sheets(b).catch((x) => toast(x.message, { error: true })); });
    el.querySelector(".dx-draw")?.addEventListener("click", (e) => {
      if (name) return added(src[0][0]);
      openMenu(e.currentTarget, [{ head: "Draw the page from" }, ...src.map(([k, d]) => ({ label: d.title || k, onSelect: () => added(k) }))]);
    });
  }
  return { el, show, added, file: (f) => alone(() => file(f)) };
}
