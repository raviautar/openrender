// OpenRender motion: the timeline under the stage. A ruler, the scenes end to end, a row for each element of the scene
// shown with its keys on it, the captions and the sounds. It draws what motion.js has and gives back what was dragged;
// what a drag means is motion-edit.js's.
//
//   const tl = createTimeline({root, get, act})
//     get()  -> {m, L, t, open, sel, key, readOnly, small, marks: [{t, id, label}], peaks(src, n), lasts(src)}
//     open: the scene whose elements show; sel: {kind: el | scene | caption | sound, id}; key: {props, t} of sel
//     act    {seek(t, {scrub}), select(sel, {key, at}), preview(ops), commit(ops), words(sel), menu(sel, x, y), hide(id), mark(id)}
//   tl.render()   tl.time(t, {follow})   tl.zoom(by | "fit")   tl.reveal()

import { icon, esc } from "./ui.js";
import { timeOf, spanOf, windows, placed, soundsOf } from "./motion-time.js";
import { nameOf, placeOf, LAYERS } from "./motion-ops.js";
import { dragOps, snapTo, snapFrame, clock } from "./motion-edit.js";

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60], PAD = 120, REACH = 7;
const PROP = { x: "Across", y: "Down", w: "Width", h: "Height", rotate: "Turn", scale: "Scale", scaleX: "Stretch across", scaleY: "Stretch down", opacity: "Opacity", blur: "Blur", size: "Text size", tracking: "Letter spacing", radius: "Corners", strokeWidth: "Line width", draw: "Line drawn", drawFrom: "Line start", value: "Number", volume: "Volume", depth: "Depth", color: "Colour", fill: "Fill", stroke: "Line colour", zoom: "Zoom" };
export const propName = (p) => PROP[p] || p.replace(/^params\./, "");
const near = (a, b) => Math.abs(a - b) < 0.004;

export function createTimeline({ root, get, act }) {
  let px = 60, fitted = true, drag = null, raf = 0;
  root.classList.add("mt");
  root.innerHTML = '<div class="mt-scroll" tabindex="0" role="group" aria-label="Timeline"><div class="mt-in"></div></div>';
  const scroll = root.querySelector(".mt-scroll"), inner = root.querySelector(".mt-in");
  const nameW = () => (get().small ? 0 : 184);
  const x = (t) => t * px;

  function fit() {
    const { L } = get(), room = scroll.clientWidth - nameW() - 24;
    if (room > 40) px = Math.max(2, Math.min(600, room / Math.max(0.5, L.total)));
  }

  // ---------- drawing

  const block = (cls, data, a, b, html, extra = "") => `<div class="mt-b ${cls}" ${data}${data.includes("role=") ? ` tabindex="0" aria-pressed="${/ on\b/.test(cls)}"` : ""} style="left:${x(a).toFixed(1)}px;width:${Math.max(3, x(b - a)).toFixed(1)}px${extra}">${html}</div>`;
  const row = (cls, name, lane, attrs = "") => `<div class="mt-row ${cls}" ${attrs}>${nameW() ? `<div class="mt-name">${name}</div>` : ""}<div class="mt-lane">${lane}</div></div>`;
  const grips = (on) => (on ? '<i class="mt-g l" data-edge="start"></i><i class="mt-g r" data-edge="end"></i>' : "");
  const diamond = (t, o, on) => `<i class="mt-k${on ? " on" : ""}" data-key="${o.t}" data-props="${esc(o.props.join(" "))}" style="left:${x(t).toFixed(1)}px"></i>`;

  function render() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }
  function draw() {
    const g = get(), { m, L, sel, readOnly, small } = g, can = !readOnly && !small;
    if (fitted && !drag) fit();
    const out = [], step = STEPS.find((s) => s * px >= 58) || 60, ticks = [];
    for (let i = 0, n = Math.floor(L.total / step + 1e-6); i <= n; i++) { const t = i * step; ticks.push(`<span style="left:${x(t).toFixed(1)}px">${step < 1 ? `${Math.round(t * 10) / 10}s` : clock(t)}</span>`); }
    const marks = (g.marks || []).map((c) => `<button type="button" class="mt-c" data-mark="${esc(c.id)}" style="left:${x(c.t).toFixed(1)}px" aria-label="${esc(c.label)}" data-tip="${esc(c.label)}"></button>`).join("");
    out.push(row("mt-ruler", `<span class="mt-total">${clock(L.total, { part: L.total % 1 > 0 })}</span>`, ticks.join("") + marks));
    const picked = (kind, id) => sel?.kind === kind && sel.id === id;
    out.push(row("mt-scenes", "Scenes", L.scenes.map((s) => {
      const tr = s.into > 0 ? `<i class="mt-tr" style="width:${x(s.into).toFixed(1)}px" data-tip="${esc(`${s.scene.transition.type}, ${s.into} s`)}"></i>` : "";
      return block(`scene${picked("scene", s.scene.id) ? " on" : ""}${g.open === s.scene.id ? " open" : ""}`, `data-scene="${esc(s.scene.id)}" role="button" aria-label="${esc(`${s.scene.name || s.scene.id}, ${s.length} seconds`)}"`, s.start, s.start + s.length, `${tr}<b>${esc(s.scene.name || s.scene.id)}</b><small>${s.length}s</small>${grips(can)}`);
    }).join("")));
    if (!small) {
      const place = placeOf(m, g.open);
      const rows = (list, at, where) => {
        if (!list?.length) return;
        const kids = (p) => list.filter((e) => (e.parent ?? null) === p).reverse(), walk = (p, d) => { for (const e of kids(p)) { out.push(element(e, at, where, d, g, can)); if (e.type === "group") walk(e.id, d + 1); } };
        walk(null, 0);
      };
      if (m.over?.length) rows(m.over, placeOf(m, "over"), "over");
      if (place.scene) { if (place.scene.camera?.keys) out.push(camera(place, g, can)); rows(place.scene.elements, place, g.open); }
      if (m.under?.length) rows(m.under, placeOf(m, "under"), "under");
      if (place.scene && !place.scene.elements.length) out.push(row("mt-none", "", `<em style="left:${x(place.start).toFixed(1)}px">${can ? "Nothing in this scene yet. Add a text, a shape or a picture with +" : "Nothing in this scene"}</em>`));
    }
    if (m.captions.length || (can && m.scenes.length)) out.push(row("mt-caps", "Captions", m.captions.map((c) => {
      const a = placed(c, L), b = placed(c, L, "to");
      return a == null ? "" : block(`cap${picked("caption", c.id) ? " on" : ""}`, `data-caption="${esc(c.id)}" role="button" aria-label="${esc(`Caption: ${c.text}`)}"`, a, b, `<b>${esc(c.text)}</b>${grips(can)}`);
    }).join("")));
    // A sound that is there more than once (an effect, a voice cut in pieces) has one row, as long as nothing overlaps.
    const heard = soundsOf(m, L), lanes = [];
    for (const s of m.sounds) {
      const p = heard.find((h) => h.id === s.id), at = placed(s, L, "at") ?? 0, len = p ? (p.open && !p.loop && g.lasts(s.src) ? Math.min(p.length, g.lasts(s.src) - p.start) : p.length) : 0.5, end = at + Math.max(0.05, len);
      const html = block(`snd${picked("sound", s.id) ? " on" : ""}${g.bad?.[s.src] ? " bad" : ""}`, `data-sound="${esc(s.id)}" data-length="${len}" role="button" aria-label="${esc(`Sound: ${s.name || s.id}`)}"`, at, end, `${wave(g.peaks(s.src, 400), p, len, g.lasts(s.src))}<b>${esc(g.bad?.[s.src] || s.name || "Sound")}</b>${grips(can)}`);
      const lane = lanes.find((l) => l.name === s.name && l.src === s.src && l.spans.every(([a, b]) => at >= b - 0.01 || end <= a + 0.01));
      if (lane) { lane.spans.push([at, end]); lane.html += html; } else lanes.push({ name: s.name, src: s.src, spans: [[at, end]], html });
    }
    for (const l of lanes) out.push(row("mt-sound", `${icon("sound", 14)}<span>${esc(l.name || "Sound")}</span>`, l.html));
    // The rows are drawn anew: what had the focus has it again.
    const had = inner.contains(document.activeElement) && document.activeElement !== inner ? focusKey(document.activeElement) : null;
    inner.style.width = `${nameW() + x(L.total) + PAD}px`;
    inner.innerHTML = `${out.join("")}<div class="mt-head" style="left:${nameW()}px"><i></i></div>`;
    if (drag?.over != null) { const at = L.scenes[drag.over]?.start ?? L.total; inner.insertAdjacentHTML("beforeend", `<div class="mt-drop" style="left:${(nameW() + x(at)).toFixed(1)}px"></div>`); }
    if (had) inner.querySelector(had)?.focus({ preventScroll: true });
    time(g.t);
  }
  const focusKey = (el) => { for (const k of ["hide", "mark", "scene", "caption", "sound"]) if (el.dataset[k] != null) return `[data-${k}="${CSS.escape(el.dataset[k])}"]`; return el.dataset.el != null ? `button[data-el="${CSS.escape(el.dataset.el)}"]` : null; };
  function keysOf(keys, place) {
    const by = [];
    for (const [p, list] of Object.entries(keys || {})) for (const k of list) { const t = timeOf(k[0], place), o = by.find((q) => near(q.t, t)); if (o) o.props.push(p); else by.push({ t, props: [p] }); }
    return by.sort((a, b) => a.t - b.t);
  }
  const isOn = (g, kind, id, o) => g.sel?.kind === kind && g.sel.id === id && g.key && near(g.key.t, o.t) && o.props.every((p) => g.key.props.includes(p));
  function element(e, place, where, depth, g, can) {
    const s = spanOf(e, { scene: place }), w = windows(e, s, 1), on = g.sel?.kind === "el" && g.sel.id === e.id, a = place.start, all = keysOf(e.keys, place);
    const soft = (f, u) => (u > f ? `<i class="mt-f" style="left:${x(f - s.from).toFixed(1)}px;width:${x(u - f).toFixed(1)}px"></i>` : "");
    const name = `<button type="button" class="mt-el" data-el="${esc(e.id)}" aria-pressed="${on}" style="padding-left:${8 + depth * 12}px">${icon({ text: "text", shape: e.shape === "ellipse" ? "ellipse" : e.shape === "line" ? "line" : "rect", image: "image", video: "play", svg: "image", group: "layers", code: "code" }[e.type], 14)}<span>${esc(nameOf(e))}</span>${LAYERS.includes(where) ? `<small>${where === "over" ? "over all" : "under all"}</small>` : ""}</button>${can ? `<button type="button" class="mt-eye" data-hide="${esc(e.id)}" aria-pressed="${!!e.hidden}" aria-label="${e.hidden ? "Show it" : "Hide it"}">${icon(e.hidden ? "eyeOff" : "eye", 14)}</button>` : ""}`;
    let html = row(`mt-elrow${on ? " on" : ""}${e.hidden ? " off" : ""}`, name, block(`el t-${e.type}`, `data-el="${esc(e.id)}"`, a + Math.min(s.from, s.leave), a + Math.max(s.leave, s.from + 0.05), `${soft(w.in.start, w.in.end)}${soft(w.out.start, w.out.end)}${grips(can)}`) + (on ? "" : all.map((o) => diamond(a + o.t, o, false)).join("")), `data-row="${esc(e.id)}"`);
    // The one selected has a row for each thing that moves.
    if (on) for (const p of Object.keys(e.keys || {})) html += row("mt-prop", `<span style="padding-left:${26 + depth * 12}px">${esc(propName(p))}</span>`, `<i class="mt-l" style="left:${x(a + Math.min(...e.keys[p].map((k) => timeOf(k[0], place)))).toFixed(1)}px;width:${x(Math.max(...e.keys[p].map((k) => timeOf(k[0], place))) - Math.min(...e.keys[p].map((k) => timeOf(k[0], place)))).toFixed(1)}px"></i>${keysOf({ [p]: e.keys[p] }, place).map((o) => diamond(a + o.t, o, isOn(g, "el", e.id, o))).join("")}`, `data-row="${esc(e.id)}"`);
    return html;
  }
  function camera(place, g) {
    const on = g.sel?.kind === "scene" && g.sel.id === place.scene.id;
    return row(`mt-cam${on ? " on" : ""}`, `${icon("zoomIn", 14)}<span>Camera</span>`, keysOf(place.scene.camera.keys, place).map((o) => diamond(place.start + o.t, o, isOn(g, "scene", place.scene.id, o))).join(""), `data-camera="${esc(place.scene.id)}"`);
  }
  // How loud a sound is, as one shape over its block.
  function wave(peaks, p, len, lasts) {
    if (!peaks?.length || !p || !lasts) return "";
    const n = Math.min(240, Math.max(8, Math.round(x(len) / 3))), d = [];
    for (let i = 0; i < n; i++) { let t = p.start + (len * i) / n; if (p.loop) t %= lasts; const v = peaks[Math.min(peaks.length - 1, Math.floor((t / lasts) * peaks.length))] || 0, h = Math.max(0.6, v * 18 * Math.min(1, p.volume)); d.push(`M${i} ${(10 - h / 2).toFixed(1)}v${h.toFixed(1)}`); }
    return `<svg class="mt-w" viewBox="0 0 ${n} 20" preserveAspectRatio="none" aria-hidden="true"><path d="${d.join("")}"/></svg>`;
  }

  // Where the playhead is. follow: keep it in view while it plays.
  function time(t, { follow = false } = {}) {
    const head = inner.querySelector(".mt-head");
    if (!head) return;
    head.style.transform = `translateX(${x(t).toFixed(1)}px)`;
    if (!follow) return;
    const at = x(t), room = scroll.clientWidth - nameW();
    if (at < scroll.scrollLeft || at > scroll.scrollLeft + room - 40) scroll.scrollLeft = Math.max(0, at - 40);
  }
  function zoom(by, atX = null) {
    if (by === "fit") { fitted = true; fit(); scroll.scrollLeft = 0; draw(); return; }
    const r = scroll.getBoundingClientRect(), over = atX == null ? x(get().t) - scroll.scrollLeft : atX - r.left - nameW(), t = (scroll.scrollLeft + over) / px;
    px = Math.max(2, Math.min(600, px * by));
    fitted = false;
    draw();
    scroll.scrollLeft = Math.max(0, t * px - over);
  }

  // ---------- the pointer

  const timeAt = (e) => (e.clientX - inner.getBoundingClientRect().left - nameW()) / px;
  function whatAt(e) {
    const el = e.target.closest?.("[data-key], .mt-b, [data-el]"), edge = e.target.closest?.("[data-edge]")?.dataset.edge;
    if (!el) return null;
    if (el.dataset.key) { const r = el.closest("[data-row], [data-camera]"); return { what: "key", id: r.dataset.row || r.dataset.camera, camera: !!r.dataset.camera, props: el.dataset.props.split(" "), t: Number(el.dataset.key) }; }
    for (const k of ["scene", "caption", "sound", "el"]) if (el.dataset[k]) return { what: k, id: el.dataset[k], ...(edge ? { edge } : {}), ...(k === "sound" ? { length: Number(el.dataset.length) } : {}) };
    return null;
  }
  const selOf = (d) => (d.what === "key" ? { kind: d.camera ? "scene" : "el", id: d.id } : { kind: d.what, id: d.id });
  // What a dragged edge holds on to: the ends of scenes, the playhead, and the edges of the other things shown.
  function holds(d) {
    const { m, L, t, open } = get(), out = [0, L.total, t, ...L.scenes.map((s) => s.start)], place = placeOf(m, open);
    if (d.what !== "scene") {
      for (const e of place.scene?.elements || []) if (e.id !== d.id) { const s = spanOf(e, { scene: place }); out.push(place.start + s.from, place.start + s.leave); }
      for (const c of m.captions) if (c.id !== d.id) out.push(placed(c, L) ?? 0, placed(c, L, "to") ?? 0);
    }
    return out;
  }
  function startOf(d) {
    const { m, L } = get();
    if (d.what === "scene") { const s = L.scenes.find((q) => q.scene.id === d.id); return d.edge === "end" ? s.start + s.length : s.start; }
    if (d.what === "key") return placeOf(m, d.camera ? d.id : findPlace(d.id)).start + d.t;
    if (d.what === "el") { const p = placeOf(m, findPlace(d.id)), e = elOf(d.id), s = spanOf(e, { scene: p }); return p.start + (d.edge === "end" ? s.leave : s.from); }
    if (d.what === "caption") { const c = m.captions.find((q) => q.id === d.id); return placed(c, L, d.edge === "end" ? "to" : "from"); }
    const s = m.sounds.find((q) => q.id === d.id);
    return (placed(s, L, "at") ?? 0) + (d.edge === "end" ? d.length : 0);
  }
  const all = () => { const { m } = get(); return [...(m.under || []).map((e) => [e, "under"]), ...m.scenes.flatMap((s) => s.elements.map((e) => [e, s.id])), ...(m.over || []).map((e) => [e, "over"])]; };
  const findPlace = (id) => all().find(([e]) => e.id === id)?.[1], elOf = (id) => all().find(([e]) => e.id === id)?.[0];

  // Pressed twice: its words. (Told by what was pressed: the rows are drawn anew in between, so no element hears a double click.)
  let once = null;
  function twice(d) {
    const k = `${d.what} ${d.id}`, t = performance.now(), again = d.what !== "key" && once?.k === k && t - once.t < 450;
    once = again ? null : { k, t };
    if (again) act.words(selOf(d));
    return again;
  }
  scroll.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".mt-eye, .mt-c")) return;
    if (e.target === scroll) return;                 // its scroll bar
    const { readOnly, small } = get(), d = whatAt(e), name = e.target.closest(".mt-name");
    if (name) { if (d && !twice(d)) act.select(selOf(d), { at: "in" }); return; }
    if (!e.target.closest(".mt-lane, .mt-head")) return;
    const touch = e.pointerType === "touch", ruler = !!e.target.closest(".mt-ruler, .mt-head") || !d;
    // A finger on the rows scrolls them; on the ruler and on a small screen it moves the time.
    if (touch && !ruler && !small) { drag = { tap: d, x0: e.clientX, y0: e.clientY, id: e.pointerId }; return; }
    if (touch && ruler && !small && !e.target.closest(".mt-ruler, .mt-head")) return;
    e.preventDefault();
    scroll.focus({ preventScroll: true });
    scroll.setPointerCapture(e.pointerId);
    drag = { d, id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: timeAt(e), scrub: ruler || small, can: !readOnly && !small, moved: false, from: d && !ruler ? startOf(d) : 0, ops: [], px0: px };
    // (a finger on the rows may be about to scroll them: the time moves once it goes sideways, or was a tap)
    if (drag.scrub) { if (small && d) drag.tapped = d; if (touch && small && !e.target.closest(".mt-ruler, .mt-head")) drag.wait = true; else act.seek(timeAt(e), { scrub: true }); }
  });
  scroll.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id || drag.tap) return;
    if (drag.scrub) { if (Math.abs(e.clientX - drag.x0) > 4) { drag.moved = true; drag.wait = false; } if (drag.wait) return; act.seek(timeAt(e), { scrub: true }); return; }
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
    if (!drag.can) return;
    if (!drag.moved) { drag.moved = true; drag.holds = holds(drag.d); act.select(selOf(drag.d), { key: drag.d.what === "key" ? { props: drag.d.props, t: drag.d.t } : null, still: true }); root.classList.add("dragging"); }
    const { m, L } = get(), { d } = drag, dt = (e.clientX - drag.x0) / drag.px0;
    if (d.what === "scene" && !d.edge) {
      // A scene picked up: where it would go.
      const t = timeAt(e), i = L.scenes.findIndex((s) => s.scene.id === d.id);
      let to = L.scenes.findIndex((s) => t < s.start + s.length / 2);
      if (to < 0) to = L.scenes.length;
      drag.over = to === i || to === i + 1 ? null : to;
      drag.ops = drag.over == null ? [] : [{ op: "scene.move", scene: d.id, to: to > i ? to - 1 : to }];
      draw();
      return;
    }
    const base = drag.m ||= m, want = drag.from + dt, t = snapFrame(e.metaKey || e.ctrlKey ? want : snapTo(want, drag.holds, REACH / px), m.fps);
    drag.ops = dragOps(base, d, t - drag.from, { alt: e.altKey });
    act.preview(drag.ops.length ? drag.ops : null);
    if (d.what === "key" && drag.ops.length) act.keyAt?.(drag.ops[0].to);
  });
  function end(e, keep) {
    if (!drag || e.pointerId !== drag.id) return;
    const g = drag;
    drag = null;
    root.classList.remove("dragging");
    if (g.tap) { if (keep && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 10) act.select(selOf(g.tap), { at: "in" }); return; }
    if (g.scrub) { if (keep) act.seek(timeAt(e), {}); if (g.tapped && !g.moved && keep) act.select(selOf(g.tapped), { still: true }); return; }
    if (!g.moved) { if (keep && !twice(g.d)) act.select(selOf(g.d), { key: g.d.what === "key" ? { props: g.d.props, t: g.d.t } : null, at: g.d.what === "key" ? "key" : "in" }); return; }
    act.preview(null);
    if (keep && g.ops.length) act.commit(g.ops);
    render();
  }
  scroll.addEventListener("pointerup", (e) => end(e, true));
  scroll.addEventListener("pointercancel", (e) => end(e, false));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && drag?.moved && !drag.scrub) { e.preventDefault(); e.stopPropagation(); act.preview(null); drag = null; root.classList.remove("dragging"); render(); } }, true);
  scroll.addEventListener("click", (e) => {
    const hide = e.target.closest("[data-hide]"), mark = e.target.closest("[data-mark]");
    if (hide) act.hide(hide.dataset.hide);
    else if (mark) act.mark(mark.dataset.mark);
    else if (e.detail === 0 && e.target.closest(".mt-el")) act.select({ kind: "el", id: e.target.closest(".mt-el").dataset.el }, { at: "in" });      // by keyboard
  });
  // A scene, a caption or a sound by keyboard: Return or Space takes it; Return again, on the one taken, opens its words.
  scroll.addEventListener("keydown", (e) => {
    const b = e.target.matches?.(".mt-b[tabindex]") && e.target, d = b && whatAt(e), { sel } = get();
    if (!d || !["Enter", " "].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (sel?.kind === d.what && sel.id === d.id)) return;
    e.preventDefault(); e.stopPropagation();
    act.select(selOf(d), { at: "in" });
  });
  scroll.addEventListener("contextmenu", (e) => { const d = whatAt(e); if (!d) return; e.preventDefault(); act.select(selOf(d), { still: true, key: d.what === "key" ? { props: d.props, t: d.t } : null }); act.menu(selOf(d), e.clientX, e.clientY); });
  // Pinch, or ⌘ with the wheel: the time gets wider where the mouse is.
  scroll.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.01), e.clientX); }, { passive: false });
  new ResizeObserver(() => { if (fitted) render(); }).observe(scroll);

  return { render, draw, time, zoom, get dragging() { return !!drag?.moved; }, reveal() { inner.querySelector(".mt-elrow.on, .mt-b.on")?.scrollIntoView({ block: "nearest", inline: "nearest" }); } };
}
