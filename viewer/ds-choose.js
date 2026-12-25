// OpenRender: a design, a deck, a doc or a whiteboard that starts on a design system ("With a design system…" in the New
// menus), and the one new designs and decks use when nothing is said (lib/defaults.mjs; a server without it just doesn't offer that).

import { api, icon, esc, toast, openMenu, TYPES } from "./ui.js";

const enc = encodeURIComponent;
// {designSystem: {id, title} | null}, or null where this server keeps no default.
export async function readDefaults() {
  try { const r = await fetch("/api/defaults"); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function setDefault(id) {
  const r = await fetch("/api/defaults", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ designSystem: id }) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || "Couldn't save that. Try again.");
  return j;
}

// Make one that uses this system ("" for none, whatever the default is). -> the render
export async function createOn(type, system) {
  const a = await api.create(type, null, null, { designSystem: system || null });
  // a server that makes renders its own way may not take the system along
  return (a.designSystem || "") === (system || "") ? a : api.patch(a.id, { designSystem: system || null });
}

// The dialog. open(a): what to do with the new render.
export async function chooseSystem({ open = (a) => { location.href = a.url; } } = {}) {
  let list, now;
  try { [list, now] = await Promise.all([api.list(), readDefaults()]); } catch (e) { toast(e.message, { error: true }); return; }
  const systems = list.filter((a) => a.type === "design-system" && !a.archivedAt), def = now?.designSystem?.id || "";
  const d = document.createElement("dialog");
  d.className = "oa-dialog ds-choose";
  d.setAttribute("aria-label", "Start with a design system");
  if (!systems.length) {
    d.innerHTML = `<h2>No design systems yet</h2><p>Make one here, or ask your agent to make one from your code.</p>
      <div class="actions"><button type="button" class="btn" value="no">Close</button><button type="button" class="btn primary" value="make">Make a design system</button></div>`;
  } else {
    const row = (id, title, colours, tag = "") => `<label class="dsc-row"><input type="radio" name="dsc" value="${esc(id)}"${id === (def || systems[0].id) ? " checked" : ""}><span class="dsc-cols" aria-hidden="true">${colours.slice(0, 5).map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span><span class="dsc-name">${esc(title)}</span>${tag}</label>`;
    d.innerHTML = `<h2>Start with a design system</h2>
      <div class="dsc-kinds" role="radiogroup" aria-label="Make">${["design", "slides", "doc", "sheet", "whiteboard"].map((t, i) => `<label><input type="radio" name="dsc-kind" value="${t}"${i ? "" : " checked"}><span><span class="type-ink" data-type="${t}">${icon(t, 16)}</span>${esc(TYPES[t].one)}</span></label>`).join("")}</div>
      <div class="dsc-list" role="radiogroup" aria-label="Design system">${systems.map((a) => row(a.id, a.title, ((a.preview || a.card?.preview)?.colors || []).map((c) => (typeof c === "string" ? c : c?.css || "")), a.id === def ? '<span class="chip">Default</span>' : "")).join("")}${def ? row("", "None", []) : ""}</div>
      ${now ? `<label class="dsc-def"><input type="checkbox" name="dsc-def"> Use it for every new design and deck</label>` : ""}
      <div class="actions"><button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Make it</button></div>`;
  }
  document.body.append(d);
  const box = d.querySelector('[name="dsc-def"]'), chosen = (name) => [...d.querySelectorAll(`[name="${name}"]`)].find((x) => x.checked)?.value, picked = () => chosen("dsc") ?? "";
  const tick = () => { if (box) box.checked = picked() === def; };
  tick();
  d.addEventListener("change", (e) => { if (e.target.name === "dsc") tick(); });
  let busy = false;
  d.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (e.target === d || b?.value === "no") return d.close();
    if (!b || busy) return;
    busy = true;
    try {
      const id = picked(), type = chosen("dsc-kind") || "design";
      if (b.value === "make") return open(await api.create("design-system"));
      if (box && box.checked !== (id === def)) await setDefault(box.checked ? id || null : null);
      await open(await createOn(type, id));
    } catch (x) { toast(x.message, { error: true }); busy = false; }
  });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}
export const systemItem = (opt) => ({ label: "With a design system…", iconHtml: `<span class="type-ink" data-type="design-system">${icon("design-system", 16)}</span>`, onSelect: () => chooseSystem(opt) });

// The ··· menu of a render that has no panel to pick its system in (a doc, a sheet, a whiteboard): the one it uses, and the
// others. changed(): it uses another one now.
export function systemRow(a, anchor, changed = () => {}) {
  if (a.readOnly || !["doc", "sheet", "whiteboard"].includes(a.type)) return [];
  return [{ label: "Design system", icon: "design-system", hint: a.uses?.title || "None", onSelect: async () => {
    let list;
    try { list = (await api.list()).filter((x) => x.type === "design-system" && (!x.archivedAt || x.id === a.designSystem)); } catch (e) { toast(e.message, { error: true }); return; }
    const use = (x) => async () => {
      if ((x?.id || null) === (a.designSystem || null)) return;
      try { await api.patch(a.id, { designSystem: x?.id || null }); toast(x ? `Uses “${x.title}” now` : "Uses no design system now"); changed(); } catch (e) { toast(e.message, { error: true }); }
    };
    openMenu(anchor, [{ head: "Design system" }, { label: "None", checked: !a.designSystem, onSelect: use(null) },
      ...list.map((x) => ({ label: x.title, checked: x.id === a.designSystem, onSelect: use(x) })),
      ...(list.length ? [] : [{ head: "No design systems yet. Make one from + New." }])], { label: "Design system" });
  } }];
}

// In the ··· menu of a render that keeps the look it had on its system (uses.before, lib/ds.mjs earlier): one press for the
// look the system gives now, and Undo. changed(): what is open is drawn anew. charts(): a deck's drawn charts take its
// colours in the same press (slides.js recolour).
export function newLookItem(a, changed = () => {}, charts = null) {
  if (a.readOnly || !a.uses?.before) return [];
  let drawn = null;
  const set = async (systemLook) => { if (!systemLook) await drawn?.undo?.(); await api.patch(a.id, { systemLook }); a.uses = { ...a.uses, before: !systemLook }; if (systemLook) drawn = await charts?.(); changed(); };
  return [{ label: "Use the system’s new look", icon: "design-system", tip: `It keeps the look it had. This gives it the fonts and colours “${a.uses.title}” gives now.`, onSelect: async () => {
    try {
      await set("now");
      toast(`Drawn with the look “${a.uses.title}” gives now`, { ms: 8000, action: { label: "Undo", onClick: () => set(null).catch((e) => toast(e.message, { error: true })) } });
    } catch (e) { toast(e.message, { error: true }); }
  } }];
}

// In a deck's ··· menu: its charts from before the deck had its design system, or from before a change of it, in the
// colours it has now (slides.js chartsOff, recolour).
export async function chartColoursItem(a, deck) {
  const n = a.readOnly || !a.uses || a.uses.before ? 0 : await deck.chartsOff();
  if (n === 0) return [];
  return [{ label: "Recolour the charts", icon: "chart", hint: n ? String(n) : "", tip: `${n ? (n === 1 ? "One chart isn’t" : `${n} charts aren’t`) : "Charts that aren’t"} in the colours “${a.uses.title}” has now. This draws ${n === 1 ? "it" : "them"} in those, with the same numbers.`, onSelect: async () => {
    const r = await deck.recolour();
    if (r) toast(r.n ? `${r.n === 1 ? "One chart has" : `${r.n} charts have`} the colours of “${a.uses.title}” now` : "The charts have the system’s colours already", r.n ? { ms: 8000, action: { label: "Undo", onClick: () => r.undo() } } : {});
  } }];
}

// A design system's own menu: whether new designs and decks use it. now: readDefaults()'s answer. done(): it changed.
export function defaultItem(a, now, done = () => {}) {
  const on = now?.designSystem?.id === a.id;
  return { label: "Use for new designs and decks", checked: on, onSelect: async () => {
    try { const r = await setDefault(on ? null : a.id); toast(on ? "New designs and decks start plain again" : `New designs and decks use “${a.title}” from now on`); done(r); } catch (e) { toast(e.message, { error: true }); }
  } };
}

