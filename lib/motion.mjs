// OpenRender animations: reading, editing and what they are drawn in. The file and its edits: viewer/motion-ops.js. No
// dependencies.
//
// An edit may carry base, the hash of the text it was made from. The ops are worked out on that text and the change they
// make is put on top of what is there now, so two people's edits to different things both stand. Where somebody else
// changed the same field or the same key since, an agent's edit is refused (409) with what it says now, and nothing is
// written; a person's own page gets its way and its newest words. The last texts are kept for this, and the versions.

import fs from "./files.mjs";
import path from "node:path";
import { StoreError, staysIn } from "./store.mjs";
import { MOTION_FILE, readMotionFile, readMotionText, hashOf } from "./motion-files.mjs";
import { applyOps, checkMotion, lists, mergeMotion, leaves, same, warnings, writeMotion, changesIn, nameOf, captionsText, normalize, MAX_BYTES, OpError } from "../viewer/motion-ops.js";
import { layoutOf, soundsOf } from "../viewer/motion-time.js";
import { codeFault } from "../viewer/motion-stage.js";
import { parseTokens, toRgb, luminance } from "../viewer/ds-compile.js";
import { bundle, headers, frameDocument, stillDocument, playDocument } from "./motion-doc.mjs";

const PAST = 60;                                 // texts kept per animation, for an edit made on an older one
const MAX_INLINE = 80 << 20;                     // what a file that plays by itself may hold
const MAX_STILLS = 12;
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };
const asked = (fn) => { try { return fn(); } catch (e) { if (e instanceof OpError) throw new StoreError(400, e.message); throw e; } };

export function openMotion({ root, store, versions, ds, emit = () => {} }) {
  const VIEWER = path.join(root, "viewer");
  const past = new Map();                        // id -> Map(hash -> text), oldest first

  function dirOf(id) {
    const a = store.get(id);
    if (a.type !== "motion") throw new StoreError(400, `${id} is a ${a.type}; this works on animations (type motion)`);
    return { a, dir: store.rootOf(id) };
  }
  function remember(id, text) {
    const m = past.get(id) || past.set(id, new Map()).get(id), h = hashOf(text);
    m.delete(h); m.set(h, text);
    if (m.size > PAST) m.delete(m.keys().next().value);
    if (past.size > 200) past.delete(past.keys().next().value);
  }
  // The text a hash was given for, or null when nobody has it any more.
  function textOf(id, hash) {
    const t = past.get(id)?.get(hash);
    if (t != null) return t;
    for (const v of versions.list(id).slice(0, 40)) { const x = versions.get(id, v.id).motion?.text; if (x != null && hashOf(x) === hash) return x; }
    return null;
  }

  // ---------- the colours and type of the design system it uses

  const REF = /var\(\s*--([\w-]+)\s*(?:,[^()]*)?\)/g;
  function systemOf(id) {
    const { designSystem: sysId, systemLook } = store.get(id);
    if (!sysId) return { vars: {}, fonts: [], system: null };
    try {
      const before = ds.earlier(sysId, systemLook), css = ds.cssFor(sysId, { before }), vars = {}, fonts = [];
      for (const block of css.matchAll(/:root[^{]*\{([^}]*)\}/g)) { for (const m of block[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);?/g)) if (!Object.hasOwn(vars, m[1])) vars[m[1]] = m[2].trim().slice(0, 400); }
      for (let i = 0; i < 6; i++) for (const k in vars) vars[k] = vars[k].replace(REF, (all, n) => (Object.hasOwn(vars, n) && n !== k ? vars[n] : all)).slice(0, 400);
      for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) { const at = (k) => new RegExp(`${k}:\\s*([^;]+)`).exec(m[1])?.[1].trim(), src = /url\("([^"]+)"\)/.exec(m[1])?.[1]; if (src) fonts.push({ name: at("font-family")?.replace(/^"|"$/g, ""), src, ...(at("font-weight") ? { weight: at("font-weight") } : {}), ...(at("font-style") ? { style: at("font-style") } : {}) }); }
      const d = ds.deckVars(sysId, { before }), model = parseTokens(fs.readFileSync(path.join(store.rootOf(sysId), "project", "tokens.json"), "utf8"));
      const styles = model.type.groups.flatMap((g) => g.styles), head = styles.find((s) => /display|title|heading|headline|^h1$/i.test(s.name))?.stack || Object.entries(model.type.families).find(([k]) => /display|heading|title|serif/i.test(k))?.[1];
      const dark = d.ink && luminance(toRgb(d.ink) || { r: 0, g: 0, b: 0 }) > 0.5;       // its words are light: the ground it doesn't name is dark
      const means = { ink: d.ink || "#16181c", muted: d["ink-2"] || (dark ? "#a3a9b2" : "#5d646e"), accent: d.accent || d.ink || "#16181c", ground: d["slide-bg"] || (dark ? "#101418" : "#ffffff"), line: d.line, soft: d.soft, body: d.font, heading: head || d.font };
      for (const k in means) if (means[k] && !Object.hasOwn(vars, k)) vars[k] = means[k];
      return { vars, fonts, system: { id: sysId, title: store.get(sysId).title } };
    } catch { return { vars: {}, fonts: [], system: null }; }
  }

  // ---------- reading

  const has = (id) => { const dir = store.rootOf(id); return (src) => { const f = path.join(dir, src); return fs.existsSync(f) && staysIn(dir, f); }; };
  const places = (m) => { const L = layoutOf(m); return { length: L.total, scenes: L.scenes.map((s) => ({ id: s.scene.id, ...(s.scene.name ? { name: s.scene.name } : {}), start: s.start, end: Math.round((s.start + s.length) * 1000) / 1000 })) }; };
  const lastVersion = (id) => { try { return versions.list(id)[0] || null; } catch { return null; } };
  function read(id, { version = null } = {}) {
    const { a, dir } = dirOf(id), v = version ? versions.get(id, version) : null, f = v ? readMotionText(v.motion.text) : readMotionFile(dir), sys = systemOf(id);
    if (!v) remember(id, f.text);
    const last = v || lastVersion(id);
    return { id, title: a.title, motion: f.motion, hash: f.hash, version: last?.id || null, author: last?.author || null, updatedAt: v ? v.at : a.updatedAt, readOnly: !!a.readOnly || !!v, ...(f.broken ? { broken: f.broken } : {}), vars: sys.vars, fonts: sys.fonts, system: sys.system };
  }

  // ---------- writing

  const PATHS = { doc: "the animation's", scene: "scene", el: "", caption: "caption", sound: "sound" };
  // "el/title/keys/y/@1.2" as people say it: {at: "title", field: "y at 1.2 s"}
  function said(p) {
    const [kind, thing, ...rest] = p.split("/");
    if (kind === "doc") return { in: "doc", at: "the animation", field: [thing, ...rest].join(".") };
    const keys = rest.indexOf("keys"), prop = keys >= 0 ? rest[keys + 1] : null, at = keys >= 0 ? rest[keys + 2]?.slice(1) : null;
    return { in: kind, at: `${PATHS[kind] ?? kind} ${thing}`.trim(), id: thing, ...(prop ? { field: `${prop}'s key${at ? ` at ${at}` : "s"}` } : rest.length ? { field: rest.join(".") } : {}) };
  }
  const cut = (v) => { const s = JSON.stringify(v); return s === undefined ? null : s.length > 600 ? `${s.slice(0, 599)}…` : v; };

  // The things the ops name, and every thing in a scene or a file written whole: what they say of those is asked about.
  const named = (list, m) => list.flatMap((o) => (o?.op === "scene.put" || o?.op === "scene.remove" ? [o, { ids: lists(m).filter(([, p]) => p === (o.scene?.id ?? o.scene)).flatMap(([l]) => l.map((e) => e.id)) }] : [o, ...["el", "scene", "caption", "sound"].map((k) => ({ id: o?.[k]?.id }))]));
  const everything = (m) => [{ ids: [...m.scenes, ...lists(m).flatMap(([l]) => l), ...m.captions, ...m.sounds].map((x) => x.id) }];

  function save(id, cur, next, author, client, says = []) {
    const text = writeMotion(next);
    store.asks?.(id, "motion", cur.motion, next, { ops: says, whole: true });
    if (Buffer.byteLength(text) > MAX_BYTES) throw new StoreError(413, "An animation's file can be at most 4 MB. Put big SVGs in assets/ and use them as pictures.");
    const unchanged = text === cur.text;
    if (!unchanged) store.writeFile(id, MOTION_FILE, Buffer.from(text));
    const version = versions.record(id, author), hash = hashOf(text);
    remember(id, text);
    if (!unchanged) emit({ type: "changed", id, path: MOTION_FILE, hash, version, ...(client ? { client } : {}) });
    return { id, hash, version, ...(unchanged ? { unchanged: true } : {}), ...places(next), changed: changesIn(cur.motion, next).filter((c) => c.kind !== "order").slice(0, 40).map((c) => ({ [c.kind]: c.id, what: c.what, ...(c.fields.length ? { fields: c.fields } : {}) })), ...alarms(id, next) };
  }
  const alarms = (id, m) => { const sys = systemOf(id), w = warnings(m, { colours: sys.vars, has: has(id), fault: codeFault }); return w.length ? { warnings: w } : {}; };

  function open(id) {
    const { a, dir } = dirOf(id);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    const cur = readMotionFile(dir);
    if (cur.broken && cur.text) throw new StoreError(409, `project/motion.json isn't valid JSON, so nothing was changed: ${cur.broken}. An earlier version can be brought back.`);
    return cur;
  }
  function ops(id, list, { base = null, author, client } = {}) {
    const cur = open(id), agent = author?.kind === "agent";
    if (agent && Array.isArray(list) && list.some((o) => o?.op === "patch")) throw new StoreError(400, "patch is the page's own undo; use el.set, key.set and the other ops, or undo_change to take back a change of yours");
    if (base == null || String(base) === cur.hash) {
      if (agent && base == null) throw Object.assign(new StoreError(409, "Send base: the hash the animation was read at (get_motion gives it, and so does every write). Someone may have changed it since."), { data: { hash: cur.hash, stale: true } });
      const r = asked(() => applyOps(cur.motion, list));
      return { ...save(id, cur, r.motion, author, client, named(list, cur.motion)), results: r.results };
    }
    const old = textOf(id, String(base));
    if (old == null) throw Object.assign(new StoreError(409, "The animation changed since that base was given, and what it was then isn't known any more. Read it again and make the change on top."), { data: { hash: cur.hash, stale: true } });
    const was = readMotionText(old).motion, r = asked(() => applyOps(was, list)), clashes = [], told = [];
    let next = mergeMotion(cur.motion, was, r.motion, (p, v) => { clashes.push({ ...said(p), yours: cut(v.to), was: cut(v.from), now: cut(v.cur) }); if (cut(v.cur) === v.cur) told.push(p); return "to"; });
    if (agent) {
      // Into something somebody took out since, or out from under something they just changed.
      const before = leaves(was), mine = leaves(r.motion), now = leaves(cur.motion);
      for (const [p, v] of mine) { if (same(before.get(p), v)) continue; const [kind, thing] = p.split("/"); if (kind !== "doc" && before.has(`${kind}/${thing}/id`) && !now.has(`${kind}/${thing}/id`) && !clashes.some((c) => c.id === thing)) clashes.push({ in: kind, at: said(p).at, id: thing, yours: cut(v), now: "removed since" }) && told.push(`${kind}/${thing}`); }
    }
    // The answer holds what those say now, so the same on the newest base isn't asked about again.
    if (agent && clashes.length && clashes.length <= 20) store.told?.(id, (box, field) => told.some((p) => { const [kind, thing, ...rest] = p.split("/"); return box === (kind === "doc" ? "doc" : `${kind === "place" ? "el" : kind} ${thing}`) && (kind === "doc" ? field.startsWith([thing, ...rest].join(".")) : !rest.length || (kind === "place" ? field === "scene" : field.startsWith(rest.join(".")))); }));
    if (agent && clashes.length) throw Object.assign(new StoreError(409, `Nothing was changed: ${clashes.slice(0, 3).map((c) => [c.at, c.field].filter(Boolean).join(", ")).join("; ")}${clashes.length > 3 ? ` and ${clashes.length - 3} more` : ""} changed since you read it. Look at what is there now and make your change on top, with the hash now as base.`), { data: { hash: cur.hash, stale: true, clashes: clashes.slice(0, 20) } });
    next = asked(() => checkMotion(next));
    return { ...save(id, cur, next, author, client, named(list, cur.motion)), results: r.results, ...(cur.hash !== base ? { merged: true } : {}) };
  }

  // The whole file again. An agent says which text it replaces.
  function write(id, motion, { base = null, author, client } = {}) {
    const cur = open(id);
    if (base != null ? String(base) !== cur.hash : author?.kind === "agent" && !blank(cur.motion)) throw Object.assign(new StoreError(409, base == null ? "This replaces the whole animation, so send base: the hash it was read at." : "The animation changed since you read it. Read it again and make your change on top."), { data: { hash: cur.hash, stale: true } });
    return save(id, cur, asked(() => checkMotion(motion)), author, client, everything(cur.motion));
  }
  const blank = (m) => m.scenes.length === 1 && !m.scenes[0].elements.length && !m.captions.length && !m.sounds.length && !m.under && !m.over;

  // ---------- the documents it is drawn in

  let code = null;
  const js = () => { const at = ["motion-time.js", "motion-path.js", "motion-draw.js", "motion-stage.js", "motion-frame.js", "motion-sound.js", "motion-player.js"].map((f) => fs.statSync(path.join(VIEWER, f)).mtimeMs).join(); if (code?.at !== at) code = { at, text: bundle(VIEWER) }; return code.text; };
  const frame = (host) => ({ html: frameDocument(js()), headers: headers(host) });

  const type = (f) => MIME[path.extname(f).slice(1).toLowerCase()] || "application/octet-stream";
  // Everything it names, as data: addresses. left: what didn't come along, and why.
  function packed(id, { version = null, sound = true } = {}) {
    const r = read(id, { version }), dir = store.rootOf(id), files = {}, left = [];
    let size = 0;
    const put = (src, file, say = src) => {
      if (files[src]) return true;
      try {
        if (!file || !staysIn(path.dirname(path.dirname(file)), file)) throw new Error("gone");
        const n = fs.statSync(file).size;
        if ((size += n) > MAX_INLINE) { size -= n; left.push(`${say} is too big to go along (${Math.round(n / 1e6)} MB)`); return false; }
        files[src] = `data:${type(file)};base64,${fs.readFileSync(file).toString("base64")}`;
        return true;
      } catch { left.push(`${say} isn't there`); return false; }
    };
    const at = (src) => { const v = version && versions.fileOf(id, version, src); return v || path.join(dir, src); };
    for (const e of [...(r.motion.under || []), ...r.motion.scenes.flatMap((s) => s.elements), ...(r.motion.over || [])]) if (e.src) put(e.src, at(e.src));
    for (const f of r.motion.fonts || []) put(f.src, at(f.src));
    if (sound) for (const s of soundsOf(r.motion)) put(s.src, at(s.src));
    const fonts = [];
    for (const f of r.fonts) { const m = /^\/a\/([^/]+)\/files\/(.+)$/.exec(f.src); let file = null; try { file = store.readFile(decodeURIComponent(m[1]), decodeURIComponent(m[2])).file; } catch {} if (file && put(f.src, file, `the font ${f.name}`)) { fonts.push({ name: f.name, weight: f.weight, style: f.style, file: files[f.src] }); delete files[f.src]; } }
    return { data: { motion: r.motion, vars: r.vars, fonts, files }, title: r.title, left };
  }

  // times: seconds from the start, or "<scene>@<seconds into it>".
  function timesOf(m, v) {
    const L = layoutOf(m), list = (Array.isArray(v) ? v : String(v ?? "").split(",")).map((x) => String(x).trim()).filter(Boolean);
    if (!list.length) return [cover(m)];
    if (list.length > MAX_STILLS) throw new StoreError(400, `at most ${MAX_STILLS} frames in one picture`);
    return list.map((x) => {
      const q = /^([A-Za-z][\w-]*)@(-?[\d.]+)$/.exec(x), s = q && L.scenes.find((y) => y.scene.id === q[1]);
      if (q && !s) throw new StoreError(404, `there is no scene ${JSON.stringify(q[1])}; the scenes are ${m.scenes.map((y) => y.id).join(", ")}`);
      const t = q ? s.start + Number(q[2]) : Number(x);
      if (!Number.isFinite(t)) throw new StoreError(400, `${JSON.stringify(x)} isn't a time: seconds from the start (3.5), or a scene and seconds into it (intro@1.2)`);
      return Math.min(Math.max(0, t), L.total);
    });
  }
  // The frame that stands for it: in the first scene with something in it, once all of it has arrived.
  function cover(m) {
    const L = layoutOf(m), s = L.scenes.find((x) => x.scene.elements.length) || L.scenes[0];
    return s.start + Math.max(s.length * 0.72, Math.min(s.length - 0.1, s.into + 1));
  }
  // {url, w, h}: the page lib/look.mjs and lib/thumbs.mjs take their picture of.
  function stillUrl(id, { times = null, width = null } = {}) {
    const { dir } = dirOf(id), m = readMotionFile(dir).motion, ts = timesOf(m, times), [W, H] = m.size, many = ts.length > 1;
    const w = many ? Math.round(Math.min(width || 560, 1200, W) * Math.min(1, Math.sqrt(W / H))) : Math.min(width || 1280, Math.round(1600 * Math.min(1, W / H)), W), cols = many ? Math.min(ts.length, W > H ? 3 : 4, ts.length === 4 && W > H ? 2 : 4) : 1, gap = many ? 12 : 0, rows = Math.ceil(ts.length / cols), h = Math.round((w * H) / W);
    return { url: `/a/${encodeURIComponent(id)}/run/?still=${ts.map((t) => Math.round(t * 1000) / 1000).join(",")}&w=${w}&cols=${cols}`, w: cols * w + (cols + 1) * gap, h: rows * (h + (many ? 30 : 0)) + (rows + 1) * gap, times: ts };
  }
  function still(id, { times, w, cols, host }) {
    const p = packed(id, { sound: false }), many = String(times).split(",").length > 1, n = (v, a, b, d) => Math.min(b, Math.max(a, Math.round(Number(v)) || d));
    return { html: stillDocument(js(), p.data, timesOf(p.data.motion, times), { w: n(w, 40, 3840, 1280), cols: n(cols, 1, 6, 1), gap: many ? 12 : 0 }), headers: headers(host) };
  }

  const fileName = (title, ext) => `${String(title).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "").toWellFormed().slice(0, 80) || "animation"}.${ext}`;
  function exportFile(id, { format, version = null } = {}) {
    const { a } = dirOf(id);
    if (format === "html") { const p = packed(id, { version }); return { body: playDocument(js(), p.data, p.title), type: "text/html; charset=utf-8", name: fileName(a.title, "html"), left: p.left }; }
    if (format === "json") return { body: writeMotion(read(id, { version }).motion), type: "application/json", name: fileName(a.title, "json"), left: [] };
    if (format === "srt" || format === "vtt") return { body: captionsText(read(id, { version }).motion, format), type: format === "vtt" ? "text/vtt; charset=utf-8" : "application/x-subrip; charset=utf-8", name: fileName(a.title, format), left: [] };
    throw new StoreError(400, "an animation goes out from here as html (plays by itself), json, srt or vtt; MP4, GIF and PNG are made in the browser, from Export on its page");
  }

  // The words in it, for agents and for search: every text with where it is.
  const outline = (m) => { const L = layoutOf(m); return L.scenes.map((s) => ({ id: s.scene.id, name: s.scene.name || s.scene.id, start: s.start, length: s.length, elements: s.scene.elements.map((e) => ({ id: e.id, type: e.type, name: nameOf(e) })) })); };
  // What get_motion (mcp/motion-tools.mjs) shows, as a question per part (lib/unseen.mjs): some scenes whole, or the outline,
  // which has each thing's words when they are short, and no settings but the length and the times.
  const OUTLINE = /^(artifact title|el (text|src|name|type|parent|hidden|scene)|scene (name|length|transition\.(type|direction))|caption (text|from|to)|sound (src|at|length)|doc (size|fps|theme\..*))$/, SHORT = 100;
  function shows(id, { scenes = null }) {
    const m = readMotionFile(dirOf(id).dir).motion;
    if (Array.isArray(scenes)) { const held = new Set(scenes.flatMap((s) => [`scene ${s}`, ...lists(m).filter(([, p]) => p === s).flatMap(([l]) => l.map((e) => `el ${e.id}`))])); return (key) => held.has(key.split("\t")[0]); }
    return (key, v) => { const [box, field] = key.split("\t"); return OUTLINE.test(`${box.split(" ")[0]} ${field}`) && (v.length <= SHORT || field === "src"); };
  }
  return { read, shows, ops, write, frame, still, stillUrl, exportFile, outline, cover, hash: (id) => readMotionFile(dirOf(id).dir).hash, normalize, timesOf, places, warnings: (id) => alarms(id, readMotionFile(dirOf(id).dir).motion).warnings || [] };
}
