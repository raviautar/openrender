// OpenRender page list, for designs and whiteboards: the picker top left ("2  Page 2 ▾": the count shows with
// two pages or more) and its list. A row switches pages; hovering it shows "···" (and on a whiteboard "+", a
// subpage); "···" or a right-click opens Rename page, Duplicate page, Copy link to page, Move › (up and down among
// its siblings), Add subpage (whiteboards) and Delete page. On a whiteboard pages nest: subpages stand indented
// under their parent, which gets a chevron to fold them (remembered per viewer). Every change is an op, through
// the page's own commit, so an agent's edits and the person's merge as everywhere else.
//
// host: {kind: "design" | "whiteboard", id, nested, pages(), current(), readOnly(), counts() -> {pageId: label},
//   commit(ops, opts) -> truthy, go(id), duplicate(pageId) -> Promise<{ops, page, opts?}>,
//   removeOpts(pageIds) -> Promise<opts> (for undo), held(pageIds) -> {items, boards?, notes?},
//   boards?(pageId) -> [{id, name}], goBoard?(id)}
// The open page's boards are listed under it, a click or a tap centres one: among 40 boards the list finds one by its name.

import { icon, esc, toast, confirmDialog, openMenu, store } from "./ui.js";
import { pageTree, subtreeIds, siblingsOf, randomId } from "./canvas-ops.js";
import { K } from "./keys.js";

const $ = (s) => document.querySelector(s);
const phone = () => !!globalThis.matchMedia?.("(max-width: 640px) and (hover: none) and (pointer: coarse)").matches;

let infoP = null;
const publicBase = () => {
  infoP ||= fetch("/api/info").then((r) => r.json()).catch(() => ({}));
  return infoP.then((j) => j.publicUrl || location.origin);
};

export function pageLinkUrl(base, artifactId, pageId) {
  return `${base}/a/${encodeURIComponent(artifactId)}#page-${encodeURIComponent(pageId)}`;
}

export function initPageList(host) {
  const ul = $("#page-list");
  const foldKey = `oa-pages-folded:${host.id}`;
  let folded = new Set();
  try { folded = new Set(JSON.parse(store(foldKey) || "[]")); } catch {}
  const saveFolds = () => store(foldKey, JSON.stringify([...folded]));
  let pageClick = null;
  const word = host.kind === "whiteboard" ? "A whiteboard" : "A design";

  function render() {
    if (ul.querySelector("input")) return;   // a name is being typed
    // The row with the keyboard keeps it through a redraw (a change made meanwhile, here or by the agent).
    const a = document.activeElement, had = ul.contains(a) ? (a.dataset?.page || (a.classList?.contains("new-page") ? "+" : null)) : null;
    const pages = host.pages();
    const cur = host.current();
    const count = $("#page-count");
    count.textContent = pages.length > 1 ? String(pages.length) : "";
    count.hidden = pages.length < 2;
    count.title = `${pages.length} pages`;
    ul.replaceChildren();
    const counts = host.counts();
    const tree = pageTree(pages);
    const hasKids = new Set(pages.filter((p) => p.parent && pages.some((q) => q.id === p.parent)).map((p) => p.parent));
    const hiddenUnder = [];      // depth of a folded page we are inside
    for (const { page: p, depth } of tree) {
      while (hiddenUnder.length && hiddenUnder[hiddenUnder.length - 1] >= depth) hiddenUnder.pop();
      if (hiddenUnder.length) continue;
      if (host.nested && hasKids.has(p.id) && folded.has(p.id)) hiddenUnder.push(depth);
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(p.id === cur));
      li.dataset.page = p.id;
      li.tabIndex = -1;
      if (host.nested) li.style.paddingLeft = 9 + depth * 16 + "px";
      const kids = host.nested && hasKids.has(p.id);
      const fold = host.nested
        ? (kids ? `<button type="button" class="pfold" aria-label="${folded.has(p.id) ? "Show" : "Hide"} subpages" aria-expanded="${!folded.has(p.id)}">${icon(folded.has(p.id) ? "right" : "down", 13)}</button>` : '<span class="pfold"></span>')
        : "";
      li.innerHTML = `<span class="tick">${p.id === cur ? icon("check", 14) : ""}</span>${fold}<span class="pname">${esc(p.name)}</span><span class="count">${counts[p.id] || ""}</span>`
        + (host.readOnly() ? "" : (host.nested ? `<button type="button" class="icon-btn padd" aria-label="Add a subpage" data-tip="Add subpage">${icon("plus", 15)}</button>` : "")
          + `<button type="button" class="icon-btn pmore" aria-label="Page actions" aria-haspopup="menu">${icon("more", 15)}</button>`);
      // A double click renames, so a single click waits a moment before it switches pages.
      li.addEventListener("click", (e) => {
        if (e.target.closest(".pmore, .padd, .pfold, input")) return;
        clearTimeout(pageClick);
        if (host.readOnly() || e.detail === 0) { toggle(false); host.go(p.id); return; }
        if (e.detail > 1) return;
        pageClick = setTimeout(() => { toggle(false); host.go(p.id); }, 220);
      });
      li.querySelector("button.pfold")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (folded.has(p.id)) folded.delete(p.id); else folded.add(p.id);
        saveFolds();
        render();
      });
      li.querySelector(".pmore")?.addEventListener("click", (e) => { e.stopPropagation(); openMenu(e.currentTarget, menuItems(p)); });
      li.querySelector(".padd")?.addEventListener("click", (e) => { e.stopPropagation(); addPage(p.id); });
      li.addEventListener("contextmenu", (e) => {
        if (host.readOnly()) return;
        e.preventDefault();
        e.stopPropagation();
        openMenu(null, menuItems(p), { x: e.clientX, y: e.clientY });
      });
      if (!host.readOnly()) li.querySelector(".pname").addEventListener("dblclick", (e) => { e.stopPropagation(); clearTimeout(pageClick); rename(p.id); });
      if (!host.readOnly()) li.addEventListener("pointerdown", (e) => dragRow(e, li, p));
      ul.append(li);
      // the open page's boards under it, two or more: a click centres one (on a phone a tap), so among forty boards the
      // list finds one by its name, also zoomed out where the names are too small to read
      const its = p.id === cur && host.boards ? host.boards(p.id) : [];
      if (its.length > 1 || (its.length && phone())) for (const bd of its) ul.append(boardRow(bd));
    }
    if (!host.readOnly()) {
      const add = document.createElement("li");
      add.className = "new-page";
      add.setAttribute("role", "option");
      add.setAttribute("aria-selected", "false");
      add.tabIndex = -1;
      add.innerHTML = `<span class="tick">${icon("plus", 14)}</span><span>New page</span>`;
      add.addEventListener("click", (e) => { e.stopPropagation(); addPage(null); });
      ul.append(add);
    }
    if (had) (had === "+" ? ul.querySelector(".new-page") : [...ul.children].find((li) => li.dataset.page === had))?.focus({ preventScroll: true });
  }

  function boardRow(bd) {
    const li = document.createElement("li");
    li.className = "board-row";
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    li.dataset.board = bd.id;
    li.tabIndex = -1;
    li.innerHTML = `<span class="tick"></span><span class="pname">${esc(bd.name)}</span>`;
    li.addEventListener("click", (e) => { e.stopPropagation(); toggle(false); host.goBoard(bd.id); });
    return li;
  }

  // A row dragged up or down among its sibling pages: a line shows where it goes, and it moves there on release
  // (one undo step, as Move up and Move down). A mouse or pen; a finger scrolls the list.
  let dragged = false;
  ul.addEventListener("click", (e) => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
  function dragRow(e, li, p) {
    if (e.button !== 0 || e.pointerType === "touch" || e.target.closest("button, input")) return;
    const sibs = siblingsOf(host.pages(), p.id);
    const from = sibs.findIndex((q) => q.id === p.id);
    if (sibs.length < 2 || from < 0) return;
    const y0 = e.clientY;
    let on = false, line = null, slot = from;
    const rowOf = (id) => [...ul.children].find((x) => x.dataset.page === id);
    const move = (ev) => {
      if (!on) {
        if (Math.abs(ev.clientY - y0) < 5) return;
        on = true;
        clearTimeout(pageClick);
        li.classList.add("pdragging");
        line = document.createElement("div");
        line.className = "pdrop";
        ul.append(line);
      }
      ev.preventDefault();
      // The slot: before the first sibling whose middle is below the pointer (its subpages go with it).
      const rows = sibs.map((q) => rowOf(q.id));
      slot = rows.findIndex((r) => r && ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
      if (slot < 0) slot = sibs.length;
      const ur = ul.getBoundingClientRect();
      let y;
      if (slot < sibs.length) y = rows[slot].getBoundingClientRect().top - 1;
      else {
        const last = sibs[sibs.length - 1].id;
        const block = new Set(subtreeIds(host.pages(), last));
        const tail = [...ul.children].filter((x) => block.has(x.dataset.page)).pop() || rows[rows.length - 1];
        y = tail.getBoundingClientRect().bottom + 1;
      }
      line.style.top = y - ur.top + ul.scrollTop - 1 + "px";
    };
    const end = (ev) => {
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", end, true);
      removeEventListener("pointercancel", end, true);
      if (!on) return;
      line?.remove();
      li.classList.remove("pdragging");
      dragged = true;
      setTimeout(() => { dragged = false; }, 0);
      if (ev.type === "pointercancel") return;
      const at = slot > from ? slot - 1 : slot;
      if (at !== from) host.commit([{ op: "page.move", id: p.id, at }], { label: "Move page" });
    };
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", end, true);
    addEventListener("pointercancel", end, true);
  }

  function menuItems(p) {
    const pages = host.pages();
    const sibs = siblingsOf(pages, p.id);
    const at = sibs.findIndex((q) => q.id === p.id);
    const move = [];
    if (at > 0) move.push({ label: "Move up", icon: "up", onSelect: () => host.commit([{ op: "page.move", id: p.id, at: at - 1 }], { label: "Move page" }) });
    if (at < sibs.length - 1) move.push({ label: "Move down", icon: "down", onSelect: () => host.commit([{ op: "page.move", id: p.id, at: at + 1 }], { label: "Move page" }) });
    const items = [
      { label: "Rename page", icon: "rename", onSelect: () => rename(p.id) },
      { label: "Duplicate page", icon: "copy", onSelect: () => duplicate(p.id) },
      { label: "Copy link to page", icon: "link", onSelect: () => copyLink(p.id) },
    ];
    if (move.length || host.nested) items.push("-");
    if (move.length) items.push({ label: "Move", icon: "layers", items: move });
    if (host.nested) items.push({ label: "Add subpage", icon: "plus", onSelect: () => addPage(p.id) });
    items.push("-", {
      label: "Delete page", icon: "trash", danger: true, disabled: pages.length < 2,
      tip: pages.length < 2 ? `${word} keeps at least one page` : undefined, onSelect: () => remove(p),
    });
    return items;
  }

  function nextName() {
    const pages = host.pages();
    const names = new Set(pages.map((p) => p.name));
    let n = pages.length + 1;
    while (names.has(`Page ${n}`)) n++;
    return `Page ${n}`;
  }

  // A new page at the end, or a subpage under `parent`: opened, its name selected to type over.
  function addPage(parent) {
    const id = "pg" + randomId(6);
    const page = { id, name: nextName() };
    if (parent) page.parent = parent;
    if (!host.commit([{ op: "page.add", page }], { label: parent ? "Add subpage" : "New page" })) return;
    if (parent && folded.delete(parent)) saveFolds();
    host.go(id);
    toggle(true);
    rename(id);
  }

  let finishName = null;        // the name being typed, if there is one: called, it is saved as it stands
  let typedName = null;         // the op it would be, for the queue's copy while the server is away
  function rename(id) {
    if (ul.hidden) toggle(true);
    const li = ul.querySelector(`li[data-page="${CSS.escape(id)}"]`);
    const span = li?.querySelector(".pname");
    if (!span) return;
    const page = host.pages().find((p) => p.id === id);
    const input = document.createElement("input");
    input.className = "page-input";
    input.value = page.name;
    input.setAttribute("aria-label", "Page name");
    span.replaceWith(input);
    li.querySelectorAll(".count, .padd, .pmore").forEach((el) => { el.hidden = true; });
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      finishName = typedName = null;
      const v = input.value.replace(/\s+/g, " ").trim();
      input.remove();
      if (save && v && v !== page.name) host.commit([{ op: "page.update", id, set: { name: v } }], { label: "Rename page" });
      render();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    finishName = () => finish(true);
    typedName = () => {
      const v = input.value.replace(/\s+/g, " ").trim();
      return v && v !== page.name ? [{ op: "page.update", id, set: { name: v } }] : [];
    };
    input.addEventListener("click", (e) => e.stopPropagation());
    // A phone's keyboard makes the list shorter (artifact.css): the name being typed stays in it.
    const vv = window.visualViewport;
    const see = () => { if (input.isConnected) requestAnimationFrame(() => input.scrollIntoView({ block: "nearest" })); else vv.removeEventListener("resize", see); };
    vv?.addEventListener("resize", see);
  }

  async function duplicate(id) {
    let d;
    try { d = await host.duplicate(id); } catch (e) { toast(e.message, { error: true }); return; }
    if (!d || !host.commit(d.ops, { label: "Duplicate page", ...(d.opts || {}) })) return;
    host.go(d.page);
    toast("Page duplicated");
  }

  async function copyLink(id) {
    const url = pageLinkUrl(await publicBase(), host.id, id);
    try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast(url, { ms: 6000 }); }
  }

  async function remove(page) {
    const pages = host.pages();
    const ids = subtreeIds(pages, page.id);
    const held = host.held(ids);
    const subs = ids.length - 1;
    const parts = [];
    if (subs) parts.push(`${subs} subpage${subs === 1 ? "" : "s"}`);
    if (held.boards) parts.push(`${held.boards} artboard${held.boards === 1 ? "" : "s"}`);
    if (held.notes) parts.push(`${held.notes} note${held.notes === 1 ? "" : "s"}`);
    if (held.items) parts.push(`${held.items} item${held.items === 1 ? "" : "s"}`);
    if (parts.length) {
      toggle(false);
      const what = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
      const many = subs + (held.boards || 0) + (held.notes || 0) + (held.items || 0) > 1;
      const ok = await confirmDialog({
        title: `Delete “${page.name}”?`, body: `It holds ${what}, which ${many ? "go" : "goes"} with it. ${K("⌘Z")} brings ${subs ? "them" : "the page"} back.`, confirm: "Delete page", danger: true,
      });
      if (!ok) return;
    }
    let opts;
    try { opts = (await host.removeOpts?.(ids)) || {}; } catch (e) { toast(`Couldn't delete it: ${e.message}`, { error: true }); return; }
    if (!host.pages().some((p) => p.id === page.id)) return;      // gone meanwhile
    const wasHere = ids.includes(host.current());
    // Where it stood, so the page that takes its place (or the one before it, when it was last) opens next.
    const at = host.pages().findIndex((p) => p.id === page.id);
    if (host.commit([{ op: "page.remove", id: page.id, force: true, ...(host.saw ? { was: host.saw(ids, opts) } : {}) }], { label: "Delete page", ...opts }) && wasHere) {
      const left = host.pages();
      const sibs = page.parent ? left.find((p) => p.id === page.parent) : null;
      const near = left[Math.min(Math.max(at, 0), left.length - 1)];
      host.go(sibs?.id || near?.id || left[0]?.id);
    }
  }

  // The keyboard: ↑ ↓ (Home, End) walk the rows, Enter or Space opens a page (or makes a new one), F2 renames, Shift+F10
  // opens the row's menu, Option+↑ ↓ moves the page. Escape closes the list and gives the keyboard back to the page
  // button; going on from it (Tab, F6) closes it too.
  ul.addEventListener("focusout", (e) => { const to = e.relatedTarget; if (to && !ul.contains(to) && !to.closest?.(".menu, dialog, #page-button") && !ul.querySelector("input")) toggle(false); });
  ul.addEventListener("contextmenu", (e) => { if (e.target.closest?.("li") && menuAt && Date.now() - menuAt < 600) { e.preventDefault(); e.stopPropagation(); } }, true);
  let menuAt = 0;
  ul.addEventListener("keydown", (e) => {
    const li = e.target.closest?.("li");
    // A button in a row (its ⋯) has the keyboard: its keys are no design's (Backspace deleted what was selected behind).
    if (li && e.target !== li) { if (!e.metaKey && !e.ctrlKey && e.key !== "Escape" && e.key !== "Tab") e.stopPropagation(); return; }
    if (!li) return;
    const rows = [...ul.querySelectorAll(":scope > li")];
    const at = rows.indexOf(li);
    const to = (i) => { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus(); };
    if (!e.metaKey && !e.ctrlKey) e.stopPropagation();   // arrows would nudge the selection; ⌘Z and the like still work
    if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
      e.preventDefault();
      const p = host.pages().find((q) => q.id === li.dataset.page), r = li.getBoundingClientRect();
      if (p && !host.readOnly()) { menuAt = Date.now(); openMenu(null, menuItems(p), { x: r.left + 24, y: r.bottom, keys: true, label: p.name }); }
      return;
    }
    if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const sibs = siblingsOf(host.pages(), li.dataset.page), i = sibs.findIndex((q) => q.id === li.dataset.page), n = i + (e.key === "ArrowUp" ? -1 : 1);
      if (i >= 0 && n >= 0 && n < sibs.length && !host.readOnly()) host.commit([{ op: "page.move", id: li.dataset.page, at: n }], { label: "Move page" });
      return;
    }
    if (e.key === "ArrowDown") to(at + 1);
    else if (e.key === "ArrowUp") to(at - 1);
    else if (e.key === "Home") to(0);
    else if (e.key === "End") to(rows.length - 1);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (li.classList.contains("new-page")) { addPage(null); return; }
      toggle(false);
      if (li.dataset.board) { host.goBoard(li.dataset.board); return; }
      host.go(li.dataset.page);
      $("#page-button").focus();
    } else if (e.key === "F2" && li.dataset.page && !host.readOnly()) { e.preventDefault(); rename(li.dataset.page); }
    else if (e.key === "Escape") { e.preventDefault(); toggle(false); $("#page-button").focus(); }
  });

  function toggle(open) {
    open = open ?? ul.hidden;
    ul.hidden = !open;
    // A closed list keeps no keyboard (some browsers leave it on a hidden row, which would take the design's keys).
    if (!open && ul.contains(document.activeElement)) document.activeElement.blur();
    $("#page-button").setAttribute("aria-expanded", String(open));
    if (open) {
      render();
      const sel = ul.querySelector('[aria-selected="true"]');
      sel?.scrollIntoView({ block: "nearest" });
      sel?.focus({ preventScroll: true });
    }
  }

  return { render, toggle, rename, addPage, finishTyping: () => finishName?.(), typedOps: () => typedName?.() || [], unfold: (id) => { if (folded.delete(id)) saveFolds(); } };
}
