// OpenRender docs: this doc beside another one (a shorter version an agent made as a doc of its own, a copy, any doc).
// The other one sits on the right, read only, marked against this one as Version history marks two versions
// (doc-compare.js): its paragraphs that aren't in this one, this one's that aren't in it (struck through), and the words
// that differ in a paragraph both have. The two scroll together, paragraph by paragraph. Take this puts one of its
// paragraphs into this doc where it stands there (one Undo each); Take out takes one of this doc's out. Switch sides
// opens the other one with this one beside it, to take the other way. On a phone the two take turns on the screen.
//
//   initBeside({A, E, stage, req, toast, say, onClose})  -> {open(otherId), close(), items(), openFromHash()}

import { parseDoc, readText, TEXT_TYPES } from "./doc-md.js";
import { diffBlocks } from "./doc-edits.js";
import { pairBlocks, markWords, counted } from "./doc-compare.js";
import { isArt } from "./doc-art.js";
import { icon, esc } from "./ui.js";
import { K } from "./keys.js";

const enc = encodeURIComponent;
const textOf = (b) => (Array.isArray(b.inl) && TEXT_TYPES.includes(b.type) && !isArt(b) ? readText(b.inl) : null);
// A block as it is put into this doc: its own copy, without the other doc's place in it.
const copyOf = (b) => { const { id, raw, dirty, ...rest } = JSON.parse(JSON.stringify(b)); return rest; };

// Its pictures and videos are files of the other doc (assets/x.png there): each is copied into this doc first, else
// the address would point at this doc's own files, where it isn't. bring(otherId, src) -> this doc's src.
// A file of the other doc by its place there: under assets/, never a way out of it (.. folded by the browser would GET
// any address of the site and keep what it says as a picture here).
// (each part is encoded when it is fetched, so only a bare . or .. part can lead out)
const ownFile = (v) => /^assets\/./.test(v) && !v.split("/").some((x) => x === ".." || x === "." || x === "");
async function withOwnFiles(b, otherId, bring) {
  const srcs = new Set();
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (k === "src" && typeof v === "string" && ownFile(v)) srcs.add(v); else walk(v); } };
  walk(b);
  if (!srcs.size || !bring) return b;
  const to = new Map();
  for (const s of srcs) to.set(s, await bring(otherId, s));
  const put = (x) => { if (Array.isArray(x)) x.forEach(put); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (k === "src" && to.has(v)) x[k] = to.get(v); else put(v); } };
  put(b);
  return b;
}

export function initBeside({ A, E, stage, req, toast, say = () => {}, tabOf = () => null, tabs = () => [], bring = null }) {
  const S = { other: null, md: "", ops: [], left: [], timer: null, set: { left: null, right: null }, phoneThat: false };
  const pane = document.createElement("aside");
  pane.className = "doc-beside";
  pane.setAttribute("aria-label", "The other doc");
  pane.hidden = true;
  document.body.append(pane);
  // On a phone: a button over this doc that shows the other one.
  const show = document.createElement("button");
  show.type = "button";
  show.className = "db-show";
  show.hidden = true;
  show.addEventListener("click", () => showThat());
  document.body.append(show);

  // The other doc's words: its tab named as this one's, else its first.
  async function load(otherId) {
    const info = await req("GET", `/api/artifacts/${enc(otherId)}/doc`);
    const here = tabOf();
    const at = here ? tabs().findIndex((t) => t.id === here.id) : -1;
    const tab = info.tabs.find((t) => here && t.title === here.title) || (at >= 0 && info.tabs[at]) || info.tabs[0];
    const t = await req("GET", `/api/artifacts/${enc(otherId)}/doc/tabs/${enc(tab.id)}`);
    return { id: otherId, title: info.title || "Untitled", tab, md: t.markdown || "" };
  }

  async function open(otherId) {
    if (otherId === A.id) return;
    try { S.other = await load(otherId); } catch (e) { toast(`Couldn't open that doc: ${e.message}`, { error: true }); return; }
    S.phoneThat = false;
    document.body.classList.add("doc-beside-on");
    document.body.classList.remove("beside-that");
    pane.hidden = false;
    show.hidden = false;
    show.innerHTML = `${icon("doc", 14)} <span>${esc(S.other.title)}</span>`;
    draw();
    const tabNow = /(?:^#|&)tab=([^&]+)/.exec(location.hash)?.[1];
    history.replaceState(null, "", `${location.pathname}${location.search}#${tabNow ? `tab=${tabNow}&` : ""}beside=${enc(otherId)}`);
    say(`${S.other.title} beside this doc. ${summary()}`);
  }
  function close() {
    if (!S.other) return;
    S.other = null;
    pane.hidden = true;
    show.hidden = true;
    pane.textContent = "";
    document.body.classList.remove("doc-beside-on", "beside-that");
    if (/(?:^#|&)beside=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search + location.hash.replace(/&?beside=[^&]*/, "").replace(/^#$/, ""));
  }
  const summary = () => {
    const n = counted(S.ops);
    const part = [n.changed && `${n.changed} paragraph${n.changed === 1 ? " differs" : "s differ"}`, n.added && `${n.added} only in that one`, n.removed && `${n.removed} only in this one`].filter(Boolean);
    return part.length ? part.join(", ") : "The two say the same";
  };

  // This doc's block for each of the other's places: the same paragraph, the one it differs from, or (only in this one) itself.
  function compare() {
    const mine = E.blocks, theirs = parseDoc(S.other.md);
    S.tab = tabOf()?.id ?? null;          // the tab of this doc it was compared with
    const raw = diffBlocks(mine, theirs), sameAs = new Map();
    let i = 0;
    for (const o of raw) { if (o.op === "same") sameAs.set(o.block, mine[i++]); else if (o.op === "del") i++; }
    S.ops = pairBlocks(raw, textOf);
    S.left = S.ops.map((o) => (o.op === "same" ? sameAs.get(o.block) : o.op === "del" ? o.block : o.op === "chg" ? o.was : null));
  }

  function draw() {
    if (!S.other) return;
    compare();
    const cls = new Map(S.ops.map((o) => [o.block, o.op === "add" ? "v-add" : o.op === "del" ? "v-del" : o.op === "chg" ? "v-chg" : ""]));
    let html = E.renderStatic(S.ops.map((o) => o.block), (b) => cls.get(b) || "");
    // Its pictures are its own.
    html = html.split(`/a/${enc(A.id)}/files/`).join(`/a/${enc(S.other.id)}/files/`);
    const keep = pane.querySelector(".db-scroll")?.scrollTop || 0;
    pane.innerHTML = `<div class="db-bar">
        <div class="db-name"><span class="db-that">${icon("doc", 14)} ${esc(S.other.title)}</span><span class="db-sum">${esc(summary())}</span></div>
        <span class="grow"></span>
        <button type="button" class="btn db-phone">This doc</button>
        <button type="button" class="btn db-switch" title="Open that doc with this one beside it">Switch sides</button>
        <button type="button" class="icon-btn db-close" aria-label="Close side by side">${icon("x", 16)}</button>
      </div>
      <div class="db-scroll" tabindex="0" aria-label="${esc(S.other.title)}, read only"><div class="doc-page db-page"><div class="doc-version"><div class="doc-blocks db-blocks">${html}</div></div></div></div>`;
    const box = pane.querySelector(".db-blocks"), els = [...box.children];
    if (els.length === S.ops.length) {
      S.ops.forEach((o, k) => {
        const el = els[k];
        el.dataset.k = k;
        if (o.op === "chg" && !markWords(el, o.words)) el.classList.replace("v-chg", "v-add");
        if (A.readOnly || o.op === "same") return;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "db-take";
        b.textContent = o.op === "del" ? "Take out" : "Take this";
        b.title = o.op === "del" ? "Take this paragraph out of this doc" : o.op === "chg" ? "Put this paragraph in place of this doc's" : "Put this paragraph into this doc here";
        b.addEventListener("click", () => take(k));
        el.prepend(b);
      });
    }
    for (const [sel, word] of [[".blk.v-add", "Only in that doc: "], [".blk.v-del", "Only in this doc: "], [".blk.v-chg", "Differs: "], ["ins.v-w", "that doc has "], ["del.v-w", "this doc has "]]) for (const el of box.querySelectorAll(sel)) el.insertAdjacentHTML("afterbegin", `<span class="sr-only">${word}</span>`);
    const scroll = pane.querySelector(".db-scroll");
    scroll.scrollTop = keep;
    scroll.addEventListener("scroll", () => follow(scroll, "right"), { passive: true });
    pane.querySelector(".db-close").addEventListener("click", close);
    pane.querySelector(".db-switch").addEventListener("click", () => { location.href = `/a/${enc(S.other.id)}#beside=${enc(A.id)}`; });
    pane.querySelector(".db-phone").addEventListener("click", () => { S.phoneThat = false; document.body.classList.remove("beside-that"); });
  }

  // One paragraph of the other into this doc, where it stands there: in place of the one it differs from, or after this
  // doc's paragraph that comes before it there. One Undo takes it back.
  // The other doc's words as they are now: changed since (an agent, another person), it is compared again. true: it was.
  async function fresh() {
    if (!S.other) return false;
    const id = S.other.id, tab = S.other.tab;
    let md;
    try { md = (await req("GET", `/api/artifacts/${enc(id)}/doc/tabs/${enc(tab.id)}`)).markdown || ""; } catch { return false; }
    if (S.other?.id !== id || S.other.tab !== tab || md === S.other.md) return false;
    S.other.md = md;
    draw();
    return true;
  }
  let taking = false;          // one at a time: a second click while a picture is copied would put it in twice
  async function take(k) {
    const o = S.ops[k];
    if (!o || taking || A.readOnly || E.held("take a paragraph from the other doc")) return;
    taking = true;
    try { await takeOne(o, k, S.left, S.tab); } finally { taking = false; }
  }
  // (left, tab: this doc's side as compared; it can be drawn again, or another tab shown, while a picture is copied)
  async function takeOne(o, k, left, tab) {
    if (await fresh()) { toast("That doc changed since the two were compared: they are compared again, look once more"); return; }
    // (its pictures copied over first; that can't be done, nothing is put in)
    let own = null;
    if (o.op !== "del") { try { own = await withOwnFiles(copyOf(o.block), S.other.id, bring); } catch { toast("Its picture couldn't be copied into this doc: nothing was put in. Try again", { error: true }); return; } }
    const live = (b) => b && E.blocks.includes(b) ? b : null;
    // Compared with another tab than the one shown, or with words no longer here: compared again, nothing put in.
    const stale = (tabOf()?.id ?? null) !== tab || (o.op === "add" && k > 0 && !left.slice(0, k).some(live) && left.slice(0, k).some(Boolean));
    if (stale) { draw(); toast("This doc changed since the two were compared: they are compared again, look once more"); return; }
    // What was typed just before is an Undo step of its own: Undo takes back the paragraph, not the words too.
    E.sealTyping?.();
    if (o.op === "chg" && live(o.was)) {
      const id = o.was.id, b = own;
      E.updateBlock(id, (x) => { for (const key of Object.keys(x)) if (key !== "id") delete x[key]; Object.assign(x, b); });
    } else if (o.op === "del" && live(o.block)) {
      E.removeBlock(o.block.id);
    } else if (o.op === "add") {
      let before = null;
      for (let j = k - 1; j >= 0 && !before; j--) before = live(left[j]);
      E.root.focus({ preventScroll: true });
      if (before) E.caret(before.id, before.type === "code" ? (before.text || "").length : textOf(before)?.length ?? 0);
      else if (E.blocks[0]) E.caret(E.blocks[0].id, 0);
      E.insertBlocks([own]);
    } else return;
    // The keys work on this doc again: ⌘Z takes it back, as the toast's Undo does.
    E.root.focus({ preventScroll: true });
    // (Its Undo takes back only this, not words typed since: doc-editor.js undoOnly.)
    const back = E.undoOnly();
    toast(o.op === "del" ? "Taken out of this doc" : "Put into this doc", { action: { label: "Undo", onClick: () => { if (!back()) toast(`Couldn't undo that: something changed since. ${K("⌘Z")} takes back one step at a time`); } } });
    draw();
  }

  // Scrolling one side brings the other to the same paragraph: the first one at the top of the side scrolled.
  function follow(from, side) {
    if (!S.other) return;
    // A scroll this did itself (to follow the other side) isn't followed back.
    const was = S.set[side];
    S.set[side] = null;
    if (was != null && Math.abs(from.scrollTop - was) < 2) return;
    const scroll = pane.querySelector(".db-scroll");
    if (!scroll || window.innerWidth <= 900) return;              // on a phone the two take turns
    // each side's own top (the other side has its bar above its words): a paragraph is put at the same height in each
    const top = from.getBoundingClientRect().top + 8, topL = stage.getBoundingClientRect().top + 8, topR = scroll.getBoundingClientRect().top + 8;
    const box = pane.querySelector(".db-blocks"), els = [...box.children];
    let k = -1, gap = 0;
    if (side === "left") {
      // this doc's first paragraph showing, and the other's place for it
      const b = E.blocks.find((x) => { const el = E.els.get(x.id); return el && !el.hidden && el.getBoundingClientRect().bottom > top; });
      k = S.left.indexOf(b);
      if (k < 0 || !els[k]) return;
      gap = E.els.get(b.id).getBoundingClientRect().top - top;
      const to = Math.round(scroll.scrollTop + els[k].getBoundingClientRect().top - topR - gap);
      if (Math.abs(to - scroll.scrollTop) < 2) return;
      scroll.scrollTop = to;
      S.set.right = scroll.scrollTop;
    } else {
      const el = els.find((x) => x.getBoundingClientRect().bottom > top);
      if (!el) return;
      k = Number(el.dataset.k);
      let b = null;
      for (let j = k; j >= 0 && !b; j--) b = S.left[j] && E.els.get(S.left[j].id) ? S.left[j] : null;
      if (!b) return;
      gap = el.getBoundingClientRect().top - top;
      const to = Math.round(stage.scrollTop + E.els.get(b.id).getBoundingClientRect().top - topL - gap);
      if (Math.abs(to - stage.scrollTop) < 2) return;
      stage.scrollTop = to;
      S.set.left = stage.scrollTop;
    }
  }
  stage.addEventListener("scroll", () => follow(stage, "left"), { passive: true });

  // This doc changed: the marks again, after a pause in the typing.
  const changed = () => { if (!S.other) return; clearTimeout(S.timer); S.timer = setTimeout(draw, 400); };
  // The other doc changing while it is beside this one (an agent writing in it): looked at every few seconds while the
  // page is in front.
  setInterval(() => { if (S.other && !document.hidden) fresh(); }, 5000)?.unref?.();
  // Another tab of this doc shown: the other doc's tab of that name (else its first) beside it, compared with this one.
  async function tabOpened() {
    if (!S.other || (tabOf()?.id ?? null) === S.tab) return;
    const id = S.other.id;
    try { const o = await load(id); if (S.other?.id === id) { S.other = o; draw(); } } catch { close(); }
  }

  // The docs to put beside it: the ones it is related to first (made from it, it from them, the same agent session),
  // then the others, newest first.
  async function items() {
    let rel = null, all = [];
    try { rel = await req("GET", `/api/artifacts/${enc(A.id)}/related`); } catch {}
    try { const l = await req("GET", "/api/artifacts"); all = Array.isArray(l) ? l : l?.artifacts || l?.items || []; } catch {}
    // (a doc both made from this one and made in the same agent session is listed once)
    const seen = new Set();
    const near = [...(rel?.from ? [rel.from] : []), ...(rel?.made || []), ...(rel?.together || [])].filter((a) => a && a.type === "doc" && a.id !== A.id && a.url !== null && !seen.has(a.id) && seen.add(a.id));
    const rest = all.filter((a) => a.type === "doc" && a.id !== A.id && !seen.has(a.id) && !a.archivedAt).sort((x, y) => String(y.updatedAt || "").localeCompare(String(x.updatedAt || ""))).slice(0, 12);
    const one = (a) => ({ label: a.title || "Untitled", icon: "doc", onSelect: () => open(a.id) });
    const out = [];
    if (near.length) out.push({ head: "Related" }, ...near.map(one));
    if (rest.length) out.push({ head: near.length ? "Other docs" : "Docs" }, ...rest.map(one));
    return out.length ? out : [{ label: "No other doc yet", disabled: true }];
  }

  // On a phone: the other one over this one, with This doc to come back; the bar's name brings it again.
  function showThat() { if (!S.other) return; S.phoneThat = true; document.body.classList.add("beside-that"); }

  // The page's address asks for one (Switch sides, a reload): read now, before the page puts its tab there.
  const asked = /(?:^#|&)beside=([^&]+)/.exec(location.hash)?.[1];
  function openFromHash() { if (asked) open(decodeURIComponent(asked)); }
  return { open, close, items, changed, tabOpened, openFromHash, showThat, get other() { return S.other; } };
}
