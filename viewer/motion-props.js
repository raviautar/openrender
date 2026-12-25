// OpenRender motion: the panel beside the stage: what is selected, with its fields. Nothing selected: the animation as a
// whole. A field with a diamond can move: the diamond puts a key at the time shown, or takes it out.
//
//   const props = createProps({root, get, act})
//     get() -> {m, L, lt, sel, key, vars, readOnly, version, made}    lt: seconds into the scene of what is selected
//              made(src): what a sound made by code was made from (motion-synth.js), else null
//     act   {edit(ops, {join}), set(id, props, {join}), toggle(id, prop), do(name), remake(sound, change)}
//   props.render()

import { icon, esc, openMenu } from "./ui.js";
import { EASES, FX, timeOf, spanOf, isNum, DEFAULT_SIZE } from "./motion-time.js";
import { findEl, placeOf, nameOf, SIZES, FPS, TRANSITIONS, DIRECTIONS, ANCHORS, LAYERS, resolve, THEME_DEFAULT } from "./motion-ops.js";
import { valueAt, canKey } from "./motion-edit.js";
import { EFFECTS, MOODS } from "./motion-synth.js";

const FX_NAMES = { fade: "Fade", slide: "Slide", pop: "Pop", blur: "Blur", wipe: "Wipe", reveal: "From behind an edge", draw: "Draw", type: "Type" };
const TR_NAMES = { cut: "Cut", fade: "Fade", push: "Push", slide: "Slide over", wipe: "Wipe", dip: "Through a colour" };
const WAYS = { up: "Up", down: "Down", left: "Left", right: "Right" };
const EASE_NAMES = { linear: "Steady", in: "Starts slow", out: "Ends slow", inOut: "Slow at both ends", back: "Past it and back", spring: "Spring", hold: "Jumps" };
const FONTS = ["system-ui", "Georgia", "Helvetica Neue", "Arial", "Times New Roman", "Courier New", "Verdana", "Trebuchet MS"];
const COLOURS = { ink: "Words", muted: "Quiet words", accent: "Accent", ground: "Background", line: "Lines", soft: "Soft" };
const hex = (c) => { const x = /^#([0-9a-f]{6})$/i.exec(c || ""); if (x) return c; const s = /^#([0-9a-f]{3})$/i.exec(c || ""); return s ? `#${[...s[1]].map((q) => q + q).join("")}` : "#888888"; };

export function createProps({ root, get, act }) {
  let sig = "", fields = [];
  root.classList.add("mp");

  // ---------- the fields: {key, label, type, value, set(v, live), ...}; a string is a heading

  const num = (key, label, value, set, o = {}) => ({ key, label, type: "num", value: value == null ? "" : Math.round(value * 1000) / 1000, set, ...o });
  const pick = (key, label, value, options, set, o = {}) => ({ key, label, type: "pick", value: value ?? "", options, set, ...o });
  const colour = (key, label, value, set, o = {}) => ({ key, label, type: "colour", value: value ?? "", set, ...o });
  const check = (key, label, value, set) => ({ key, label, type: "check", value: !!value, set });
  const fontList = (vars) => [["heading", "Headings"], ["body", "Body"], ...FONTS.map((f) => [f, f]), ...(get().m.fonts || []).map((f) => [f.name, f.name]), ...(vars.mono ? [["mono", "Code"]] : [])];
  const withOwn = (list, v) => (v && !list.some(([x]) => x === v) ? [...list, [v, v]] : list);

  function whole(m) {
    const doc = (set, join) => act.edit([{ op: "doc.set", set }], { join }), size = m.size.join("x"), theme = (k) => (v, live) => doc({ theme: { [k]: v || null } }, live && `theme-${k}`), th = m.theme || {}, cs = m.captionStyle || {}, vars = get().vars;
    const style = (k) => (v, live) => doc({ captionStyle: Object.fromEntries(Object.entries({ ...cs, [k]: v === "" ? null : v }).filter(([, x]) => x != null)) }, live && `caption-${k}`);
    return [
      "Animation",
      pick("size", "Size", size, withOwn(SIZES.map(([n, w, h]) => [`${w}x${h}`, `${n}, ${w} × ${h}`]), size), (v) => doc({ size: v.split("x").map(Number) })),
      pick("fps", "Frames a second", m.fps, FPS.map((f) => [f, String(f)]), (v) => doc({ fps: Number(v) })),
      colour("background", "Background", m.background ?? "var(--ground)", (v, live) => doc({ background: v || null }, live && "background")),
      "Colours and type",
      ...["ink", "muted", "accent", "ground"].map((k) => colour(`theme-${k}`, COLOURS[k], th[k] ?? vars[k] ?? THEME_DEFAULT[k], theme(k), { plain: true })),
      pick("heading", "Headings", th.heading ?? vars.heading ?? "system-ui", withOwn(FONTS.map((f) => [f, f]), th.heading ?? vars.heading), theme("heading")),
      pick("body", "Body", th.body ?? vars.body ?? "system-ui", withOwn(FONTS.map((f) => [f, f]), th.body ?? vars.body), theme("body")),
      "Captions",
      pick("position", "Where", cs.position ?? "bottom", [["bottom", "Bottom"], ["middle", "Middle"], ["top", "Top"]], style("position")),
      num("cap-size", "Size", cs.size ?? Math.round(Math.min(...m.size) * 0.045), style("size"), { min: 8, max: 400 }),
      colour("cap-color", "Words", cs.color ?? "#ffffff", style("color")),
      { key: "captions", type: "acts", list: [["allCaptions", m.captions.length ? "Edit them all…" : "Write them…"], ...(m.captions.length ? [["removeCaptions", "Remove them all"]] : [])] },
    ];
  }

  function sceneFields(m, s) {
    const i = m.scenes.indexOf(s), set = (k, join) => (v, live) => act.edit([{ op: "scene.set", scene: s.id, set: { [k]: v === "" ? null : v } }], { join: live && `${s.id}-${join || k}` }), tr = s.transition, z = s.camera?.keys?.zoom;
    const trSet = (k) => (v, live) => set("transition", `tr-${k}`)(k === "type" && v === "cut" ? null : { ...(tr || {}), [k]: v }, live), moves = !s.camera ? "still" : z?.length === 2 && z[0][0] === 0 && z[1][0] === "tail" && Object.keys(s.camera).length === 1 && Object.keys(s.camera.keys).length === 1 ? (z[1][1] > z[0][1] ? "in" : "out") : "own";
    return [
      "Scene",
      { key: "name", label: "Name", type: "text", value: s.name || "", set: set("name") },
      num("length", "Seconds", s.length, set("length"), { min: 0.1, max: 300, step: 0.1 }),
      colour("background", "Background", s.background ?? "", set("background"), { none: "The animation's" }),
      ...(i > 0 ? ["How it comes in", pick("tr", "Change", tr?.type ?? "cut", TRANSITIONS.map((t) => [t, TR_NAMES[t]]), trSet("type")),
        ...(tr && tr.type !== "cut" ? [num("tr-length", "Seconds", tr.length ?? 0.6, trSet("length"), { min: 0.05, max: 10, step: 0.1 })] : []),
        ...(tr && ["push", "slide", "wipe"].includes(tr.type) ? [pick("tr-dir", "Direction", tr.direction ?? "left", DIRECTIONS.map((d) => [d, WAYS[d]]), trSet("direction"))] : []),
        ...(tr?.type === "dip" ? [colour("tr-color", "Colour", tr.color ?? "#000000", trSet("color"))] : [])] : []),
      "Camera",
      pick("camera", "Moves", moves, [["still", "Stands still"], ["in", "Slowly in"], ["out", "Slowly out"], ...(moves === "own" ? [["own", "Its own keys"]] : [])], (v) => v !== "own" && set("camera")(v === "still" ? null : { keys: { zoom: v === "in" ? [[0, 1], ["tail", 1.06, "linear"]] : [[0, 1.06], ["tail", 1, "linear"]] } })),
      { key: "acts", type: "acts", list: [["duplicate", "Duplicate"], ["split", "Split here"], ...(m.scenes.length > 1 ? [["remove", "Delete"]] : [])] },
    ];
  }

  function elementFields(m, e, place) {
    const at = (p) => valueAt(m, e.id, p, get().lt), s = placeOf(m, place), sp = spanOf(e, { scene: s });
    const set = (p) => (v, live) => act.set(e.id, { [p]: v === "" ? null : v }, { join: live && `${e.id}-${p}` });
    const plain = (p) => (v, live) => act.edit([{ op: "el.set", el: e.id, set: { [p]: v === "" ? null : v } }], { join: live && `${e.id}-${p}` });
    const n = (p, label, o = {}) => num(p, label, at(p), set(p), { k: canKey(e, p) ? p : null, ...o }), c = (p, label, o = {}) => colour(p, label, at(p), set(p), { k: p, ...o });
    const t = (p, label, v) => num(p, label, v, (x) => plain(p)(p === "from" && !x ? null : p === "to" && (x === "" || x >= s.length) ? null : x), { min: 0, max: 300, step: 0.1 });
    const fx = (k, label) => {
      const f = e[k], put = (q) => (w, live) => plain(k)(q === "type" ? (w ? { ...(f || {}), type: w } : null) : { ...f, [q]: w === "" ? undefined : w }, live);
      const list = FX.filter((x) => (x !== "type" || e.type === "text") && (x !== "draw" || e.type === "shape"));
      return [label, pick(k, "Effect", f?.type ?? "", [["", "None"], ...list.map((x) => [x, FX_NAMES[x]])], put("type")),
        ...(f ? [num(`${k}-length`, "Seconds", f.length ?? (k === "in" ? 0.6 : 0.35), put("length"), { min: 0.01, max: 60, step: 0.1 })] : []),
        ...(f && ["slide", "wipe", "reveal"].includes(f.type) ? [pick(`${k}-dir`, "Direction", f.direction ?? (f.type === "wipe" ? "right" : "up"), DIRECTIONS.map((d) => [d, WAYS[d]]), put("direction"))] : []),
        ...(f && e.type === "text" && f.type !== "type" ? [pick(`${k}-by`, "One by one", f.by ?? "", [["", "All at once"], ["word", "Words"], ["letter", "Letters"], ["line", "Lines"]], put("by"))] : [])];
    };
    return [
      nameOf(e),
      ...(e.type === "text" ? [{ key: "text", label: "Words", type: "area", value: e.text, set: (v, live) => v.trim() && plain("text")(v, live) }, n("size", "Size", { min: 1, max: 4000 }), c("color", "Colour"),
        pick("font", "Font", e.font ?? "body", withOwn(fontList(get().vars), e.font), plain("font")), pick("weight", "Weight", e.weight ?? 600, withOwn([[300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Semibold"], [700, "Bold"], [900, "Black"]], e.weight), (v) => plain("weight")(Number(v))),
        pick("align", "Lines", e.align ?? "", [["", "As it stands"], ["left", "Left"], ["center", "Middle"], ["right", "Right"]], plain("align"))] : []),
      ...(e.type === "shape" ? [...(e.shape === "line" ? [] : [c("fill", "Fill", { none: "None" })]), c("stroke", "Line", { none: "None" }), n("strokeWidth", "Line width", { min: 0, max: 2000 }), ...((e.shape ?? "rect") === "rect" ? [n("radius", "Corners", { min: 0 })] : [])] : []),
      ...(["image", "video"].includes(e.type) ? [n("radius", "Corners", { min: 0 })] : []),
      ...(e.keys?.value || e.value != null ? [n("value", "Number")] : []),
      "Place",
      n("x", "Across"), n("y", "Down"), ...(e.type === "group" ? [] : [n("w", e.type === "text" ? "Wraps at" : "Width", { min: 0 }), ...(e.type === "text" ? [] : [n("h", "Height", { min: 0 })])]),
      n("rotate", "Turn", { unit: "°" }), num("scale", "Scale", at("scale") * 100, (v, live) => set("scale")(v / 100, live), { k: "scale", unit: "%" }), num("opacity", "Opacity", at("opacity") * 100, (v, live) => set("opacity")(Math.min(1, Math.max(0, v / 100)), live), { k: "opacity", unit: "%", min: 0, max: 100 }),
      ...(e.type === "group" ? [] : [pick("anchor", "Holds at", e.anchor ?? "center", ANCHORS.map((a) => [a, a === "center" ? "Middle" : a[0].toUpperCase() + a.slice(1)]), plain("anchor"))]),
      "Time",
      t("from", "From", sp.from), t("to", "Until", sp.leave),
      ...(e.type === "video" ? [num("start", "Start in the file", e.start ?? 0, plain("start"), { min: 0, step: 0.1 })] : []),
      ...(e.type === "video" ? [num("volume", "Volume", (e.volume ?? 1) * 100, (v, live) => plain("volume")(v / 100, live), { min: 0, max: 200, unit: "%" })] : []),
      ...fx("in", "Arrives"), ...fx("out", "Leaves"),
      { key: "acts", type: "acts", list: [["duplicate", "Duplicate"], ["front", "To the front"], ["back", "To the back"], ["remove", "Delete"]] },
    ];
  }

  function keyFields(m, sel, key) {
    const camera = sel.kind === "scene", on = camera ? m.scenes.find((s) => s.id === sel.id)?.camera : findEl(m, sel.id)?.el, place = placeOf(m, camera ? sel.id : findEl(m, sel.id)?.place), target = camera ? { scene: sel.id } : { el: sel.id };
    const found = key.props.map((p) => [p, on?.keys?.[p]?.find((k) => Math.abs(timeOf(k[0], place) - key.t) < 0.5 / m.fps)]).filter(([, k]) => k);
    if (!found.length) return null;
    const ease = found[0][1][2], name = typeof ease === "string" ? ease : ease == null ? "inOut" : ease.type || "own";
    return [found.length > 1 ? `Key at ${Math.round(key.t * 100) / 100} s` : "Key",
      ...found.map(([p, k]) => (isNum(k[1]) ? num(`kv-${p}`, found.length > 1 ? p : "Value", k[1], (v, live) => act.edit([{ op: "key.set", ...target, prop: p, t: k[0], value: v }], { join: live && `kv-${sel.id}-${p}-${k[0]}` })) : colour(`kv-${p}`, "Value", k[1], (v, live) => act.edit([{ op: "key.set", ...target, prop: p, t: k[0], value: v }], { join: live && `kv-${sel.id}-${p}-${k[0]}` })))),
      pick("ease", "Gets there", name, withOwn(Object.keys(EASES).map((x) => [x, EASE_NAMES[x]]), name === "own" ? "own" : null).map(([v, l]) => [v, v === "own" ? "Its own curve" : l]), (v) => v !== "own" && act.edit(found.map(([p, k]) => ({ op: "key.set", ...target, prop: p, t: k[0], value: k[1], ease: v })))),
      { key: "kacts", type: "acts", list: [["removeKey", found.length > 1 ? "Delete these keys" : "Delete this key"]] }];
  }

  function list() {
    const { m, sel, key } = get();
    if (!sel) return whole(m);
    if (sel.kind === "el") { const f = findEl(m, sel.id); return f ? [...((key && keyFields(m, sel, key)) || []), ...elementFields(m, f.el, f.place)] : whole(m); }
    if (sel.kind === "scene") { const s = m.scenes.find((x) => x.id === sel.id); return s ? [...((key && keyFields(m, sel, key)) || []), ...sceneFields(m, s)] : whole(m); }
    const x = m[`${sel.kind}s`].find((q) => q.id === sel.id);
    if (!x) return whole(m);
    const set = (k, scale = 1) => (v, live) => act.edit([{ op: `${sel.kind}.set`, [sel.kind]: x.id, set: { [k]: v === "" || v === false ? null : typeof v === "number" ? v / scale : v } }], { join: live && `${x.id}-${k}` });
    if (sel.kind === "caption") return ["Caption", { key: "text", label: "Words", type: "area", value: x.text, set: (v, live) => v.trim() && set("text")(v, live) }, num("from", "From", x.from, set("from"), { min: 0, step: 0.1 }), num("to", "Until", x.to, set("to"), { min: 0, step: 0.1 }), { key: "acts", type: "acts", list: [["remove", "Delete"]] }];
    const others = m.sounds.filter((s) => s.id !== x.id), r = get().made?.(x.src), anew = (k) => (v, live) => !live && act.remake(x.id, { [k]: v });
    // Made by code: what it was made from can be changed, and it is made anew.
    const own = !r ? [] : ["How it is made", ...(r.effect ? [pick("mk-effect", "Effect", r.effect, Object.entries(EFFECTS), anew("effect")), num("mk-pitch", "Higher, lower", r.pitch ?? 0, anew("pitch"), { min: -24, max: 24 })]
      : r.mood ? [pick("mk-mood", "Mood", r.mood, Object.entries(MOODS), anew("mood")), num("mk-length", "How long", r.length, anew("length"), { min: 1, max: 300, unit: "s" }), { key: "mk-acts", type: "acts", list: [["tune", "Another tune"], ["fit", "Until the end"]] }]
      : [num("mk-bpm", "Beats a minute", r.bpm, anew("bpm"), { min: 30, max: 300 })])];
    return ["Sound", { key: "name", label: "Name", type: "text", value: x.name || "", set: set("name") }, num("at", "Starts at", x.at ?? 0, set("at"), { min: 0, step: 0.1 }), num("start", "Start in the file", x.start ?? 0, set("start"), { min: 0, step: 0.1 }),
      num("volume", "Volume", (x.volume ?? 1) * 100, set("volume", 100), { min: 0, max: 200, unit: "%" }), num("fadeIn", "Fades in", x.fadeIn ?? 0, set("fadeIn"), { min: 0, step: 0.1 }), num("fadeOut", "Fades out", x.fadeOut ?? 0, set("fadeOut"), { min: 0, step: 0.1 }), check("loop", "Repeat", x.loop, set("loop")),
      ...(others.length ? [pick("duck", "Quieter under", x.duck?.under ?? "", [["", "Nothing"], ...others.map((o) => [o.id, o.name || o.id])], (v) => set("duck")(v ? { under: v, to: x.duck?.to ?? 0.25 } : null))] : []),
      ...own, { key: "acts", type: "acts", list: [["duplicate", "Duplicate"], ["remove", "Delete"]] }];
  }

  // ---------- drawing

  const keyState = (p) => { const { m, sel, lt } = get(), f = findEl(m, sel.id), ks = f?.el.keys?.[p], s = f && placeOf(m, f.place); return !ks?.length ? "" : ks.some((k) => Math.abs(timeOf(k[0], s) - lt) < 0.5 / m.fps) ? "at" : "has"; };
  const shown = (f) => (f.type === "colour" ? (f.value ? COLOURS[/^var\(--([\w-]+)\)$/.exec(f.value)?.[1]] || f.value : f.none || "None") : "");
  function render() {
    const { readOnly, sel, key, vars } = get();
    if (root.hidden || !root.offsetParent) return;
    fields = list();
    const next = JSON.stringify([sel, key && 1, readOnly, fields.map((f) => (typeof f === "string" ? f : [f.key, f.type, f.options, f.list, f.label]))]);
    if (next !== sig) {
      sig = next;
      const kept = root.scrollTop, focus = root.contains(document.activeElement) ? document.activeElement.dataset.f : null, off = readOnly ? " disabled" : "";
      root.innerHTML = fields.map((f, i) => {
        if (typeof f === "string") return `<h3${i ? "" : ' class="first"'}>${esc(f)}</h3>`;
        if (f.type === "acts") return readOnly ? "" : `<div class="mp-acts">${f.list.map(([k, l]) => `<button type="button" class="btn small" data-do="${k}">${esc(l)}</button>`).join("")}</div>`;
        const id = `mp-${f.key}`, dia = f.k && !readOnly ? `<button type="button" class="mp-key" data-k="${f.k}" aria-label="Key for ${esc(f.label.toLowerCase())} at this time" data-tip="Put a key here, or take it out" data-tip-pos="left"></button>` : '<span class="mp-key none"></span>';
        const box = f.type === "area" ? `<textarea id="${id}" data-f="${i}" rows="3"${off}></textarea>` : f.type === "text" ? `<input id="${id}" data-f="${i}" type="text" autocomplete="off"${off}>`
          : f.type === "num" ? `<span class="mp-num"><input id="${id}" data-f="${i}" type="text" inputmode="decimal" autocomplete="off"${off}>${f.unit ? `<i>${f.unit}</i>` : ""}</span>`
          : f.type === "check" ? `<input id="${id}" data-f="${i}" type="checkbox"${off}>`
          : f.type === "colour" ? `<button type="button" id="${id}" class="mp-col" data-f="${i}"${off}><i></i><span></span></button>`
          : `<select id="${id}" data-f="${i}"${off}>${f.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>`;
        return `<div class="mp-f ${f.type}"><label for="${id}">${esc(f.label)}</label>${box}${f.type === "area" ? "" : dia}</div>`;
      }).join("");
      root.scrollTop = kept;
      if (focus != null) root.querySelector(`[data-f="${focus}"]`)?.focus({ preventScroll: true });
    }
    for (const el of root.querySelectorAll("[data-f]")) {
      const f = fields[el.dataset.f];
      if (f.type === "check") el.checked = f.value;
      else if (f.type === "colour") { el.querySelector("i").style.backgroundColor = f.value ? resolve(f.value, { ...THEME_DEFAULT, ...vars }) : "transparent"; el.querySelector("span").textContent = shown(f); }
      else if (el !== document.activeElement || f.type === "pick") el.value = f.value;
    }
    for (const b of root.querySelectorAll("[data-k]")) b.dataset.on = keyState(b.dataset.k);
  }

  // ---------- what is typed

  const put = (f, v, live = false) => { f.set(v, live); };
  function read(el, f, live) {
    if (f.type !== "num") return put(f, el.value, live);
    const t = el.value.trim().replace(",", ".").replace(/[%°s]\s*$/, "");
    if (t === "") { if (!live) render(); return; }
    let v = /^[-+]?\d*\.?\d+$/.test(t) ? Number(t) : sum(t);
    if (v == null || !Number.isFinite(v)) { if (!live) { el.value = f.value; } return; }
    if (f.min != null) v = Math.max(f.min, v);
    if (f.max != null) v = Math.min(f.max, v);
    if (Math.abs(v - Number(f.value)) > 1e-9) put(f, v, live);
  }
  // "960-120", "1920/3"
  const sum = (t) => { const q = /^([-+]?[\d.]+)\s*([-+*/])\s*([\d.]+)$/.exec(t); if (!q) return null; const [a, b] = [Number(q[1]), Number(q[3])]; return q[2] === "+" ? a + b : q[2] === "-" ? a - b : q[2] === "*" ? a * b : b ? a / b : null; };
  root.addEventListener("input", (e) => { const f = fields[e.target.dataset?.f]; if (f && ["area", "text"].includes(f.type)) read(e.target, f, true); });
  root.addEventListener("change", (e) => { const f = fields[e.target.dataset?.f]; if (!f) return; if (f.type === "check") put(f, e.target.checked); else read(e.target, f, false); render(); });
  root.addEventListener("keydown", (e) => {
    const f = fields[e.target.dataset?.f];
    if (!f) return;
    if (f.type === "num" && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); const by = (f.step || 1) * (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1); let v = Math.round((Number(e.target.value || 0) + by) * 1000) / 1000; if (f.min != null) v = Math.max(f.min, v); if (f.max != null) v = Math.min(f.max, v); e.target.value = v; put(f, v, true); }
    else if (e.key === "Enter" && f.type !== "area" && f.type !== "pick" && f.type !== "colour") { e.preventDefault(); e.target.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (f.type === "num") e.target.value = f.value; e.target.blur(); }
  });
  root.addEventListener("focusout", (e) => { if (e.target.dataset?.f) setTimeout(render); });
  root.addEventListener("click", (e) => {
    const k = e.target.closest("[data-k]"), d = e.target.closest("[data-do]"), c = e.target.closest(".mp-col");
    if (k) act.toggle(get().sel.id, k.dataset.k);
    else if (d && ["tune", "fit"].includes(d.dataset.do)) act.remake(get().sel.id, d.dataset.do);
    else if (d) act.do(d.dataset.do);
    else if (c) colours(c, fields[c.dataset.f]);
  });
  function colours(btn, f) {
    const { vars } = get(), dot = (c) => `<span class="mp-dot" style="background-color:${esc(resolve(c, { ...THEME_DEFAULT, ...vars }))}"></span>`, all = { ...THEME_DEFAULT, ...vars };
    const names = f.plain ? [] : Object.keys(all).filter((k) => /^(#|rgb|hsl)/i.test(all[k])).sort((a, b) => (COLOURS[b] ? 1 : 0) - (COLOURS[a] ? 1 : 0)).slice(0, 24);
    openMenu(btn, [...names.map((k) => ({ label: COLOURS[k] || k.replace(/[-_]/g, " "), iconHtml: dot(`var(--${k})`), checked: f.value === `var(--${k})`, onSelect: () => put(f, `var(--${k})`) })), ...(names.length ? ["-"] : []),
      { label: "Another colour…", icon: "palette", onSelect: () => other(btn, f) }, ...(f.none ? [{ label: f.none, icon: "none", onSelect: () => put(f, f.key === "fill" ? "none" : "") }] : [])], { align: "right" });
  }
  function other(btn, f) {
    const i = document.createElement("input"), r = btn.getBoundingClientRect();
    i.type = "color";
    i.value = hex(resolve(f.value, { ...THEME_DEFAULT, ...get().vars }));
    i.className = "mp-hidden";
    i.style.cssText = `left:${r.left}px;top:${r.bottom}px`;
    document.body.append(i);
    const key = f.key, now = () => fields.find((x) => x.key === key) || f;
    i.addEventListener("input", () => put(now(), i.value, true));
    i.addEventListener("change", () => { put(now(), i.value, true); i.remove(); });
    i.click();
    setTimeout(() => { if (document.activeElement !== i) addEventListener("pointerdown", () => i.remove(), { once: true }); }, 500);
  }
  return { render };
}
