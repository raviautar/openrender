// A dashboard's Edit file, opened from Sources: a new file uploaded or its text changed, tested, then saved.
//   editFile({S, base, req, postDash, blobBytes, bytes, deliver, renderSources, open}, id)    the page's own (dash.js);
//       open(words): whether something in the box isn't saved, asked while it is open; open(null, words): it closed
import { confirmDialog, esc, icon, toast } from "./ui.js";
import { decodeText } from "./dash-page.js";
import { saveFile } from "./dash-saves.js";

const enc = encodeURIComponent;

export async function editFile({ S, base, req, postDash, blobBytes, bytes, deliver, renderSources, open }, id) {
  const ds = S.docs.datasets?.[id];
  if (!ds) return;
  const src = ds.source || {};
  const opened = S.docs.bases?.[`datasets/${id}`] ?? null;
  const stored = await blobBytes(src.url);
  if (!stored) { toast("The file can't be read right now, so it can't be edited. Try again in a moment.", { error: true }); return; }
  let name = src.name || "data.csv", format = src.format || "csv";
  const d = document.createElement("dialog");
  d.className = "oa-dialog dx-edit";
  d.setAttribute("aria-labelledby", "dx-edit-title");
  d.innerHTML = `<h2 id="dx-edit-title">Edit file</h2><p class="dx-sub">${esc(ds.title || id)}</p>
    <div class="dx-gh sub">File</div>
    <div class="dx-filebar"><button type="button" class="btn dx-upload">${icon("up", 14)}Upload</button><input type="file" hidden accept=".csv,.tsv,.json,.txt,text/csv,application/json,text/plain"><span class="dx-fmeta"></span></div>
    <textarea class="dx-edit-text" spellcheck="false" aria-label="The file's text"></textarea>
    <div class="dx-req-out" aria-live="polite"></div>
    <div class="actions"><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn" data-a="test">Test</button><button type="button" class="btn primary" data-a="save" disabled>Save</button></div>`;
  document.body.append(d);
  const ta = d.querySelector("textarea"), out = d.querySelector(".dx-req-out"), save = d.querySelector('[data-a="save"]'), meta = d.querySelector(".dx-fmeta");
  ta.value = decodeText(stored);
  const original = ta.value;    // as the box has it
  const showMeta = () => { meta.textContent = `${name} · ${format.toUpperCase()} · ${bytes(new Blob([ta.value]).size)}`; save.disabled = ta.value === original && name === src.name; };
  showMeta();
  ta.addEventListener("input", showMeta);
  ta.addEventListener("keydown", (e) => e.stopPropagation());
  const input = d.querySelector("input[type=file]");
  d.querySelector(".dx-upload").addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    ta.value = decodeText(await file.arrayBuffer());
    name = file.name;
    const ext = (name.split(".").pop() || "").toLowerCase();
    format = ["csv", "tsv", "json"].includes(ext) ? ext : ext === "txt" ? "text" : format;
    showMeta();
  });
  d.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) { if (e.target === d) leave(); return; }
    if (b.dataset.a === "cancel") { d.close(); return; }
    if (b.dataset.a === "test") {
      out.textContent = "Testing…";
      try {
        const t = await req("POST", `${base}/source/${enc(id)}`, { params: S.setVals, source: { ...src, name, format }, text: ta.value });
        out.innerHTML = t.status === "ok" ? `<span class="dx-ok">Works: ${(t.rows || []).length} row${(t.rows || []).length === 1 ? "" : "s"}, ${(t.columns || []).length} column${(t.columns || []).length === 1 ? "" : "s"}${t.columns?.length ? ` (${esc(t.columns.slice(0, 6).join(", "))}${t.columns.length > 6 ? ", …" : ""})` : ""}</span>` : `<span class="dx-bad">${esc(t.message || "It didn't load. Try again.")}</span>`;
      } catch (er) { out.innerHTML = `<span class="dx-bad">${esc(er.message)}</span>`; }
    }
    if (b.dataset.a === "save") {
      save.disabled = true;
      try {
        const up = await req("POST", `${base}/upload?name=${enc(name)}`, ta.value, "application/octet-stream");
        const r = await saveFile({ post: postDash, read: () => req("GET", base), ask: confirmDialog, id, title: ds.title, was: src, base: opened, source: { kind: "file", url: up.url, name: up.name, format } });
        if (!r) { out.textContent = "Not saved. Your text is still here."; save.disabled = false; return; }
        d.close();
        toast("File saved. The page shows the new rows.");
        S.docs = await req("GET", base);
        if (S.frame) { S.frame.docs = { ...S.frame.docs, datasets: S.docs.datasets }; deliver(S.frame, id, { force: true }); }
        renderSources();
      } catch (er) { out.innerHTML = `<span class="dx-bad">${esc(er.message)}</span>`; save.disabled = false; }
    }
  });
  d.addEventListener("close", () => { d.remove(); open(null, words); });
  const words = () => ta.value !== original;
  // a click beside the box or Escape: what was typed or uploaded isn't dropped without asking
  const leave = async () => { if (!words() || await confirmDialog({ title: "Close without saving?", body: "Your changes to the file will be lost.", confirm: "Close", danger: true })) d.close(); };
  d.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(); } }, true);
  d.addEventListener("cancel", (e) => { if (e.target === d && words()) { e.preventDefault(); leave(); } });
  open(words);
  d.showModal();
  ta.focus();
}
