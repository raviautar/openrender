// OpenRender code renders: reading, writing and editing the text, compiling a React component, the document it runs in
// (lib/code-frame.mjs), what the open page said about its last run, and the changes between versions. No dependencies
// beyond the vendored Sucrase, which only translates text: the server never runs a render's code.
//
// A write carries base, the hash of the text it was made from; when the text has changed since, it is refused (409)
// with the hash now, so neither an agent nor another tab can write over a person's edit without reading it. An agent
// that replaces the whole text must send it.

import fs from "./files.mjs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { StoreError } from "./store.mjs";
import { asOne } from "./atomic.mjs";
import { CODE_INDEX, readCodeFile, codeJson, indexText, hashOf } from "./code-files.mjs";
import { frameDocument, frameHeaders, SCRIPT_HOSTS, FONT_HOSTS } from "./code-frame.mjs";
import { near, openLibs } from "./code-libs.mjs";
import { KINDS, MAX_TEXT, STARTER, kindOf, extOf } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";
import { unified, countChanges } from "../viewer/code-diff.js";
import { nearText, spotsOf, looseSpots } from "../viewer/near-text.js";

const CACHE = 60, CACHE_CHARS = 8e6;
// The kinds of chart plotly.js (viewer/vendor/code) lacks and plotly-all.js has, in quotes as a render names them.
const PLOTLY_MORE = /(['"`])(?:scatter3d|surface|mesh3d|cone|streamtube|volume|isosurface|scattergeo|choropleth|scattergl|scatterpolar|scatterpolargl|barpolar|candlestick|ohlc|waterfall|funnel|funnelarea|indicator|table|sankey|sunburst|treemap|icicle|parcoords|parcats|splom|carpet|scattercarpet|contourcarpet|scattersmith|heatmapgl|pointcloud)\1/;
const MAX_REACT = 1024 * 1024;      // people's components are a few hundred KB at most; compiling grows faster than the text
const COMPILE_MS = 8000;
const REPORTS = ["runtime", "blocked", "compile", "load", "promise", "left", "empty"];

// systemCss(id): a design system's tokens.css and its components' styles, for a page that uses one.
export function openCode({ root, store, versions, emit = () => {}, compileMs = COMPILE_MS, systemCss = () => null, fetchWeb }) {
  const libsOf = openLibs({ store, ...(fetchWeb ? { fetchWeb } : {}) });
  const VENDOR = path.join(root, "viewer", "vendor", "code");
  const BRIDGE = path.join(root, "viewer", "render-bridge.js");
  let manifest = null;
  const libs = () => (manifest ||= JSON.parse(fs.readFileSync(path.join(VENDOR, "manifest.json"), "utf8")).libs);

  function dirOf(id) {
    const a = store.get(id);
    if (a.type !== "code") throw new StoreError(400, `${id} is a ${a.type}; this works on code renders`);
    return { a, dir: store.rootOf(id) };
  }
  const lastVersion = (id) => { try { return versions.list(id)[0] || null; } catch { return null; } };
  const pristine = (c) => c.text === STARTER[c.kind];

  // ---------- compiling

  // On a thread of its own (lib/code-worker.mjs), one component at a time, stopped when one takes too long.
  let worker = null, jobs = 0;
  let turn = Promise.resolve();
  function translate(text, language) {
    const run = turn.then(() => new Promise((resolve) => {
      const w = (worker ||= startWorker()), id = ++jobs;
      const end = (r) => { clearTimeout(t); w.off("message", hear); w.off("error", broke); w.off("exit", broke); resolve(r); };
      const hear = (m) => { if (m.id === id) end(m); };
      const broke = () => { if (worker === w) worker = null; end({ problem: { message: "This couldn't be compiled." } }); };
      const t = setTimeout(() => { if (worker === w) worker = null; end({ problem: { message: "This took too long to compile. Make it shorter or simpler." } }); w.terminate(); }, compileMs);
      w.on("message", hear); w.on("error", broke); w.on("exit", broke);
      w.postMessage({ id, text, language });
    }));
    turn = run.catch(() => {});
    return run;
  }
  function startWorker() {
    const w = new Worker(new URL("./code-worker.mjs", import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 512 } });
    w.unref();
    return w;
  }

  const compiled = new Map();     // language + hash -> a promise of {js, scripts} or {problem}
  let held = 0;                   // characters kept in it
  function compile(text, language) {
    if (text.length > MAX_REACT) return Promise.resolve({ problem: { kind: "compile", message: `A ${language === "javascript" ? "3D part" : "React component"} can be at most 1 MB.` } });
    const part = language === "javascript", key = `${language}:${hashOf(text)}`;
    if (compiled.has(key)) return compiled.get(key).out;
    const out = translate(text, language).then((r) => {
      if (r.problem) return { problem: { kind: "compile", ...r.problem } };
      try { return part ? resolvePart(r.js, text) : resolveImports(r.js, text); } catch (e) { return { problem: { kind: "compile", message: e.message, ...(Number.isInteger(e.loc?.line) ? { line: e.loc.line } : {}) } }; }
    });
    compiled.set(key, { out, size: text.length });
    held += text.length;
    for (const [k, v] of compiled) { if (compiled.size <= 1 || (compiled.size <= CACHE && held <= CACHE_CHARS)) break; compiled.delete(k); held -= v.size; }
    return out;
  }

  const lineOf = (text, needle) => { const i = text.indexOf(needle); return i < 0 ? undefined : text.slice(0, i).split("\n").length; };
  // A 3D part imports the geometry library and nothing else (viewer/part-worker.js).
  function resolvePart(js, text) {
    for (const [, , name] of js.matchAll(/\brequire\(\s*(['"])([^'"\n]+)\1\s*\)/g)) if (name !== "replicad") throw Object.assign(new Error(`"${name}" isn't included. A 3D part can import from replicad only.`), { loc: { line: lineOf(text, `"${name}"`) ?? lineOf(text, `'${name}'`) } });
    if (!/\bexports\s*\.\s*(?:default|main)\s*=|\bmodule\.exports\s*=|exports,\s*['"](?:default|main)['"]/.test(js)) throw new Error('The part isn\'t exported. Write "export default" in front of the function that makes it.');
    return { js, scripts: [] };
  }
  function resolveImports(js, text) {
    const known = libs();
    const want = new Set(["react", "react/jsx-runtime", "react-dom/client"]);
    for (const m of js.matchAll(/\brequire\(\s*(['"])([^'"\n]+)\1\s*\)/g)) want.add(m[2]);
    const files = [], seen = new Set();
    const add = (name) => {
      if (seen.has(name)) return;
      seen.add(name);
      // three's add-ons: three/addons/x and three/examples/jsm/x, with .js or without
      const more = /^three\/(?:addons|examples\/jsm)\/(.+?)(?:\.js)?$/.exec(name), key = more ? `three/examples/jsm/${more[1]}.js` : name;
      const lib = Object.hasOwn(known, key) ? known[key] : name.startsWith("lodash/") ? known.lodash : null;
      if (!lib) {
        const own = name.startsWith("./") || name.startsWith("../") || name.startsWith("/");
        const message = own ? `"${name}" can't be imported: a React render is one file. Put that code in it.`
          : more ? `"${name}" isn't one of three's add-ons here. They are: ${Object.keys(known).map((n) => /^three\/examples\/jsm\/(.+)\.js$/.exec(n)?.[1]).filter(Boolean).join(", ")}.`
          : /^@\/components\/ui\//.test(name) ? `"${name}" isn't one of the shadcn/ui components here.`
          : `"${name}" isn't included. A React render can import: ${importable().join(", ")}.`;
        throw Object.assign(new Error(message), { loc: { line: lineOf(text, `"${name}"`) ?? lineOf(text, `'${name}'`) } });
      }
      for (const n of lib.needs || []) add(n);
      if (!files.includes(lib.file)) files.push(lib.file);
    };
    for (const n of want) add(n);
    if (!/\bexports\s*\.\s*default\s*=|\bmodule\.exports\s*=|_createStarExport|exports,\s*['"]default['"]/.test(js)) {
      throw new Error("The component isn't exported. Write \"export default\" in front of it.");
    }
    // Plotly comes twice: the usual kinds of chart (1.4 MB), and all of it (5 MB) for a render that names one of the others.
    const at = files.findIndex((f) => /^plotly(-all)?\.js$/.test(f));
    if (at >= 0) {
      const all = PLOTLY_MORE.test(text) || files.includes("plotly-all.js");
      files.splice(at, 1, all ? "plotly-all.js" : "plotly.js");
      for (let i = files.length - 1; i > at; i--) if (/^plotly(-all)?\.js$/.test(files[i])) files.splice(i, 1);
    }
    return { js, scripts: files.filter((f) => f !== "rt.js") };
  }
  function importable() {
    const names = Object.keys(libs()).filter((n) => !/^(?:@\/|[^@].*\/)|^sheetjs$|^plotly\.js-/.test(n));
    return [...names, "three/addons/… (OrbitControls and the like)", "@/components/ui/… (shadcn/ui)", "@/lib/utils"];
  }

  // The addresses a page loads from the web: they need a connection, and only some hosts are let through.
  function external(text) {
    const hosts = new Set(), refused = new Set();
    // Tag by tag, each to its own ">", so the time taken grows with the text and no faster.
    const start = /<(?:script|link)\b/gi;
    for (let m; (m = start.exec(text)) && hosts.size + refused.size < 100;) {
      const end = text.indexOf(">", m.index);
      if (end < 0) break;
      start.lastIndex = end;
      const tag = text.slice(m.index, Math.min(end, m.index + 4000));
      const h = /\b(?:src|href)\s{0,9}=\s{0,9}["']?(?:https?:)?\/\/([^/"'\s>]+)/i.exec(tag)?.[1].toLowerCase();
      if (!h || (/^<link/i.test(tag) && /\brel\s{0,9}=\s{0,9}["']?(?:preconnect|dns-prefetch|canonical|icon)/i.test(tag))) continue;
      (SCRIPT_HOSTS.includes(h) || FONT_HOSTS.includes(h) ? hosts : refused).add(h);
    }
    return { external: [...hosts], refused: [...refused] };
  }

  // What is known about a text without running it: {problem?, external?, refused?}.
  async function check(c) {
    if (c.kind === "react" || c.kind === "part") { const r = await compile(c.text, c.language); return r.problem ? { problem: r.problem } : {}; }
    if (c.kind === "html") { const e = external(c.text); return { ...(e.external.length ? { external: e.external } : {}), ...(e.refused.length ? { refused: e.refused } : {}) }; }
    return {};
  }

  // ---------- reading and writing

  async function read(id, { version = null } = {}) {
    const { a, dir } = dirOf(id);
    const v = version ? versions.get(id, version) : lastVersion(id);
    const c = version ? v.code : readCodeFile(dir);
    const run = runs.get(id);
    return {
      id, title: a.title, kind: c.kind, language: c.language, file: c.file, text: c.text, hash: c.hash,
      version: v?.id || null, author: v?.author || null, updatedAt: version ? v.at : a.updatedAt, readOnly: !!a.readOnly || !!version,
      ...(pristine(c) ? { untouched: true } : {}),
      ...(await check(c)), ...(c.kind === "html" && libsOf.kept(id) ? { kept: libsOf.kept(id) } : {}),
      ...filesOf(id, c), ...(version ? {} : pagesOf(id, c)),
      ...(run && run.hash === c.hash ? { run: { ok: run.ok, errors: run.errors, at: run.at, ...(run.watched == null ? {} : { watched: run.watched }), ...(run.by ? { by: run.by } : {}), ...(run.made ? { made: run.made } : {}) } } : {}),
    };
  }

  const stale = (c) => Object.assign(new StoreError(409, "The code changed since you read it. Read it again and make your change on top."), { data: { hash: c.hash, stale: true } });

  async function save(id, c, next, author, client) {
    if (typeof next.text !== "string") throw new StoreError(400, "text is needed: the whole file");
    if (Buffer.byteLength(next.text) > MAX_TEXT) throw new StoreError(413, "A code render can be at most 23 MB.");
    const same = next.text === c.text && next.kind === c.kind && next.language === c.language;
    // The text and its version, or neither when the disk refuses one.
    const version = asOne(() => {
      if (same) return versions.record(id, author);
      const meta = codeJson(next.kind, next.language);
      store.writeFile(id, "project/" + meta.file, Buffer.from(next.text));
      if (meta.kind !== c.kind || meta.language !== c.language || meta.file !== c.file) {
        store.writeFile(id, CODE_INDEX, Buffer.from(indexText(meta)));
        if (meta.file !== c.file) try { store.deleteFile(id, "project/" + c.file); } catch {}
      }
      return versions.record(id, author);
    });
    const now = readCodeFile(store.rootOf(id));
    if (!same) emit({ type: "changed", id, path: CODE_INDEX, hash: now.hash, version, ...(client ? { client } : {}) });
    return { id, hash: now.hash, version, kind: now.kind, language: now.language, file: now.file, lines: now.text ? now.text.split("\n").length - (now.text.endsWith("\n") ? 1 : 0) : 0, ...(same ? { unchanged: true } : {}), ...(await check(now)), ...filesOf(id, now) };
  }

  // The kind and the language a write asks for, else as they are.
  function target(c, { kind, language }) {
    let k = c.kind;
    if (kind != null) { k = kindOf(kind); if (!k) throw new StoreError(400, `unknown kind ${JSON.stringify(kind)}; one of ${Object.keys(KINDS).join(", ")}`); }
    let l = k === c.kind ? c.language : undefined;
    if (language != null) {
      if (k === "code" && !languageOf(language)) throw new StoreError(400, `unknown language ${JSON.stringify(language)}; a name or an extension, like python or .py (text when it has none)`);
      l = language;
    }
    const n = codeJson(k, l);
    return { kind: n.kind, language: n.language };
  }

  function write(id, { text, base, kind, language }, { author, client } = {}) {
    const { a, dir } = dirOf(id);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    const c = readCodeFile(dir);
    if (base == null ? author?.kind === "agent" && !pristine(c) : String(base) !== c.hash) {
      if (base == null) throw Object.assign(new StoreError(409, "This replaces the whole code, so send base: the hash you read it at. Someone may have changed it since."), { data: { hash: c.hash, stale: true } });
      throw stale(c);
    }
    return save(id, c, { ...target(c, { kind, language }), text: text ?? c.text }, author, client);
  }

  // Exact text replaced, every edit or none. Each text must be there once, unless all is true.
  function edit(id, edits, { base, author, client } = {}) {
    const { a, dir } = dirOf(id);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    if (!Array.isArray(edits) || !edits.length) throw new StoreError(400, "edits is a list with at least one {find, replace}");
    const c = readCodeFile(dir);
    if (base != null && String(base) !== c.hash) throw stale(c);
    let text = c.text;
    edits.forEach((e, i) => {
      const n = edits.length > 1 ? `Edit ${i + 1}: ` : "";
      if (typeof e?.find !== "string" || !e.find) throw new StoreError(400, `${n}find is needed: the exact text to replace`);
      if (typeof e.replace !== "string") throw new StoreError(400, `${n}replace is needed: the new text ("" removes it)`);
      let spots = spotsOf(text, e.find), replace = e.replace;
      if (!spots.length && e.find.trim()) { const l = looseSpots(text, e.find, replace); spots = l.spots; replace = l.replace; }
      if (!spots.length) {
        const near = nearText(text, e.find.trim()), find = JSON.stringify(e.find.length > 120 ? e.find.slice(0, 119) + "…" : e.find);
        throw Object.assign(new StoreError(409, `${n}that text isn't in the code${i ? " after the edits before it" : ""}: ${find}. ${near ? `The nearest there is ${JSON.stringify(near)}: copy it exactly.` : "Read it again and copy the text exactly."}`), { data: { hash: c.hash } });
      }
      if (spots.length > 1 && !e.all) throw new StoreError(400, `${n}that text is there ${spots.length} times. Take in more of what is around it, or send all: true.`);
      let out = "", from = 0;
      for (const [a, b] of spots) { out += text.slice(from, a) + replace; from = b; }
      text = out + text.slice(from);
    });
    return save(id, c, { kind: c.kind, language: c.language, text }, author, client);
  }

  // ---------- versions compared

  // from and to: version ids; to is the text now when left out, from the version before to.
  function diff(id, { from = null, to = null } = {}) {
    const { dir } = dirOf(id);
    const list = versions.list(id);          // newest first
    const toId = to && to !== "current" ? to : null;
    const ti = toId ? list.findIndex((v) => v.id === toId) : 0;
    if (ti < 0) throw new StoreError(404, `no version ${toId}`);
    const fromId = from || list[ti + 1]?.id || null;
    const b = toId ? versions.get(id, toId).code : readCodeFile(dir);
    const a = fromId ? versions.get(id, fromId).code : { text: "", kind: b.kind, file: b.file };
    return { id, from: fromId, to: toId || list[0]?.id || null, before: a.text, after: b.text, ...countChanges(a.text, b.text), ...(a.file !== b.file ? { renamed: { from: a.file, to: b.file } } : {}), unified: unified(a.text, b.text, { from: a.file, to: b.file }) };
  }

  // ---------- files beside a page: <link href="style.css"> and <script src="app.js"> load the code files titled so in
  // the page's job (beside, below), so a page can be three files that are each a render, each with its own versions and comments.

  const NAME = /^(?:\.\/)?([A-Za-z0-9][A-Za-z0-9._-]{0,80}\.[A-Za-z0-9]{1,16})$/;
  const TYPES = { css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", txt: "text/plain" };
  // The names a page's own tags ask for: a plain file name, beside it (no folder, no address).
  function namesIn(text) {
    const out = [];
    for (const m of String(text).matchAll(/<(?:link|script)\b[^>]{0,2000}?\b(?:href|src)\s{0,9}=\s{0,9}["']?([^"'\s>]{1,200})/gi)) {
      const n = NAME.exec(m[1])?.[1];
      if (n && TYPES[n.split(".").pop().toLowerCase()] && !out.includes(n)) out.push(n);
    }
    return out;
  }
  // name (lower case) -> the code file of that title a page gets: the one linked to it by hand (its loads); else the
  // newest made in the page's own agent session; else the newest in the page's folder, when a person made one of the
  // two (two agent sessions there are two jobs). Never one only because it has the title: two jobs side by side, or an
  // old page and a file another job made since, don't share.
  function beside(id) {
    const a = store.get(id), at = a.folder || null, links = a.loads || {}, out = new Map(), rank = new Map();
    for (const m of store.metas()) {
      if (m.type !== "code" || m.id === id || m.archivedAt) continue;
      const k = String(m.title || "").trim().toLowerCase();
      if (!NAME.test(k)) continue;
      const r = links[k] === m.id ? 3 : a.session && m.session === a.session ? 2
        : at && (m.folder || null) === at && !(a.session && m.session) ? 1 : 0;
      if (!r) continue;
      const was = out.get(k);
      if (!was || r > rank.get(k) || (r === rank.get(k) && String(m.updatedAt) > String(was.updatedAt))) { out.set(k, m); rank.set(k, r); }
    }
    return out;
  }
  // The files a page names, and which render each one is (id null: none of that title beside it).
  function files(id, text) {
    const names = namesIn(text);
    if (!names.length) return [];
    const there = beside(id);
    return names.map((name) => ({ name, id: there.get(name.toLowerCase())?.id || null }));
  }
  function filesOf(id, c) { const f = c.kind === "html" ? files(id, c.text) : []; return f.length ? { files: f } : {}; }
  // A code file's side: the pages that load it by its title (those beside gives it to), [{id, title}].
  function pagesOf(id, c) {
    const a = store.get(id), name = String(a.title || "").trim().toLowerCase();
    if (c.kind !== "code" || !NAME.test(name) || !TYPES[name.split(".").pop()]) return {};
    const out = [];
    for (const m of store.metas()) {
      if (m.type !== "code" || m.id === id || m.archivedAt || out.length >= 8) continue;
      try { const p = readCodeFile(store.rootOf(m.id)); if (p.kind === "html" && namesIn(p.text).some((n) => n.toLowerCase() === name) && beside(m.id).get(name)?.id === id) out.push({ id: m.id, title: m.title }); } catch {}
    }
    return out.length ? { pages: out } : {};
  }
  // What a page's frame gets for one of them: the file's text as it is now, or null.
  function sibling(id, name) {
    const n = NAME.exec(String(name))?.[1], type = n && TYPES[n.split(".").pop().toLowerCase()];
    if (!type || store.get(id).type !== "code") return null;
    const m = beside(id).get(n.toLowerCase());
    if (!m) return null;
    const c = readCodeFile(store.rootOf(m.id));
    return c.kind === "code" ? { text: c.text, type: `${type}; charset=utf-8`, id: m.id } : null;
  }

  // A page with the files beside it inside it, as one file that works wherever it is opened: a stylesheet as a <style>,
  // a script in its place, or (defer, async) at the end of the body, where it would have run.
  function whole(id, text) {
    const at = beside(id), get = (n) => { const m = NAME.exec(n)?.[1] && at.get(NAME.exec(n)[1].toLowerCase()); if (!m) return null; const c = readCodeFile(store.rootOf(m.id)); return c.kind === "code" ? c.text : null; };
    const late = [];
    let out = String(text).replace(/<link\b[^>]{0,2000}?>/gi, (tag) => {
      const href = /\bhref\s{0,9}=\s{0,9}["']?([^"'\s>]+)/i.exec(tag)?.[1], css = /\brel\s{0,9}=\s{0,9}["']?stylesheet/i.test(tag) && href && get(href);
      return css == null || css === false ? tag : `<style>\n${css.replace(/<\/style/gi, "<\\/style")}\n</style>`;
    }).replace(/<script\b([^>]{0,2000}?)>\s*<\/script>/gi, (tag, attrs) => {
      const src = /\bsrc\s{0,9}=\s{0,9}["']?([^"'\s>]+)/i.exec(attrs)?.[1], js = src && get(src);
      if (js == null || js === false) return tag;
      const rest = attrs.replace(/\s+(?:src\s{0,9}=\s{0,9}(?:"[^"]*"|'[^']*'|[^\s>]+)|defer\b|async\b)/gi, ""), body = `<script${rest}>\n${js.replace(/<\/script/gi, "<\\/script")}\n</script>`;
      if (/\b(defer|async)\b/i.test(attrs) && !/type\s*=\s*["']?module/i.test(attrs)) { late.push(body); return ""; }
      return body;
    });
    if (late.length) out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${late.join("\n")}\n</body>`) : out + "\n" + late.join("\n");
    return out;
  }

  // ---------- the document it runs in

  // hash: the text the page asked for. Another one is never sent in its place: what the page allows and reports is about
  // the text it knows.
  async function frame(id, { host, version = null, hash = null, dark = false, card = false, libs = true } = {}) {
    const { a, dir } = dirOf(id);
    const c = version ? versions.get(id, version).code : readCodeFile(dir);
    if (hash && hash !== c.hash) throw new StoreError(409, "The code changed. Reload the page.");
    if (c.kind === "code") throw new StoreError(404, "A code file is shown as text; it has nothing to run.");
    const info = { id, kind: c.kind, hash: c.hash, readOnly: !!a.readOnly || !!version, version: version || null, ...(card ? { card: true } : {}) };
    let code = c;
    if (c.kind === "react" || c.kind === "part") {
      const r = await compile(c.text, c.language);
      if (r.problem) return { html: "<!doctype html><title>Not compiled</title>", headers: frameHeaders(host, "svg", "none") };
      code = { ...c, js: r.js, scripts: r.scripts };
    }
    let system = null;
    if (a.designSystem) try { system = systemCss(a.designSystem, a.systemLook); } catch {}
    // A web page's libraries come from beside it (lib/code-libs.mjs).
    if (c.kind === "html" && libs) code = { ...c, text: near(c.text, id, host) };
    const { html, nonce } = frameDocument(info, code, { bridge: fs.existsSync(BRIDGE), dark, system });
    // Our server is in its policy only for a page that names files beside it or loads libraries, and only that page's own folder.
    return { html, headers: frameHeaders(host, c.kind, nonce, c.kind === "html" && (code.text !== c.text || namesIn(c.text).length) ? id : null) };
  }

  // ---------- what the open page found when it ran: the agent asks for it after a write

  const runs = new Map();          // id -> {hash, ok, errors, watched?, at}; watched: seconds since it had started
  const WATCHED = 3;
  // Whether a run says how the text runs: it broke, or it was watched for s seconds (an open page that doesn't say is taken at its word).
  const enough = (r, s = WATCHED) => !r.ok || r.watched == null || r.watched >= s;
  const waiting = new Map();       // id -> Set(fn)
  const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);
  function report(id, b = {}) {
    dirOf(id);
    const errors = (Array.isArray(b.errors) ? b.errors : []).slice(0, 10).map((e) => ({
      kind: REPORTS.includes(e?.kind) ? e.kind : "runtime", message: clip(e?.message, 1000), ...(Number.isInteger(e?.line) ? { line: e.line } : {}), ...(Number.isInteger(e?.col) ? { col: e.col } : {}),
    }));
    const r = { hash: clip(b.hash, 32), ok: !errors.some((e) => e.kind !== "blocked"), errors, ...(b.by === "server" ? { by: "server" } : {}), at: new Date().toISOString() };
    // A 3D part says how big it came out: {size: [w, d, h] mm, volume mm³, solids, parts, gap?: {message, line}}.
    const m = b.made, size = Array.isArray(m?.size) && m.size.length === 3 && m.size.every(Number.isFinite) ? m.size.map((x) => Math.round(x * 1000) / 1000) : null;
    if (size && Number.isFinite(m.volume)) r.made = { size, volume: Math.round(m.volume * 100) / 100, solids: Math.min(1e5, Math.max(0, m.solids | 0)), parts: Math.min(1e5, Math.max(0, m.parts | 0)), ...(m.gap?.message ? { gap: { message: clip(m.gap.message, 500), ...(Number.isInteger(m.gap.line) ? { line: m.gap.line } : {}) } } : {}) };
    if (Number.isFinite(b.watched)) r.watched = Math.min(3600, Math.max(0, Math.floor(b.watched)));
    // The first moment of a run doesn't take the place of a longer look at the same text.
    const was = runs.get(id);
    if (was?.hash === r.hash && enough(was) && !enough(r)) return { ok: true };
    runs.set(id, r);
    if (runs.size > 500) runs.delete(runs.keys().next().value);
    for (const fn of waiting.get(id) || []) fn(r);
    return { ok: true };
  }
  // Whether the text as it is now didn't even start: its last run, of this very text, stopped at compiling.
  function broken(id) {
    const r = runs.get(id);
    if (!r || r.ok || !r.errors.some((e) => e.kind === "compile")) return false;
    try { return r.hash === readCodeFile(dirOf(id).dir).hash; } catch { return false; }
  }
  // want: seconds it must have been watched. When the time is up, what is there.
  function waitReport(id, { ms = 0, want = 0, signal } = {}) {
    const { dir } = dirOf(id);
    const now = () => { const r = runs.get(id); return r && r.hash === readCodeFile(dir).hash ? r : null; };
    const answer = (r) => (r ? { ran: true, ok: r.ok, errors: r.errors, at: r.at, ...(r.watched == null ? {} : { watched: r.watched }), ...(r.by ? { by: r.by } : {}), ...(r.made ? { made: r.made } : {}) } : { ran: false, note: "No open page has run this code. Give the user the link, or ask them to open it." });
    const have = now();
    if ((have && enough(have, want)) || !(ms > 0)) return Promise.resolve(answer(have));
    return new Promise((resolve) => {
      const set = waiting.get(id) || waiting.set(id, new Set()).get(id);
      const done = () => { clearTimeout(t); set.delete(hear); if (!set.size) waiting.delete(id); resolve(answer(now())); };
      const hear = () => { const r = now(); if (r && enough(r, want)) done(); };
      const t = setTimeout(done, ms);
      set.add(hear);
      signal?.addEventListener("abort", done, { once: true });
    });
  }

  const downloadName = (id, c = null) => {
    const { a, dir } = dirOf(id);
    const k = c || readCodeFile(dir), ext = extOf(k.kind, k.language);
    // A title that is a file name already (style.css, index.html) keeps it, not style.css.css.
    const title = a.title.replace(new RegExp(`\\.${ext.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), "");
    return `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "").toWellFormed().match(/^.{0,80}/su)[0] || "render"}.${ext}`;
  };

  // An agent brings a version back only over the text it has read, as with any other write.
  function restorable(id, base, author) {
    if (author?.kind !== "agent") return;
    const c = readCodeFile(dirOf(id).dir);
    if (base == null) throw Object.assign(new StoreError(409, "This replaces the whole code, so send base: the hash get_code gave you. Someone may have changed it since."), { data: { hash: c.hash, stale: true } });
    if (String(base) !== c.hash) throw stale(c);
  }
  const close = () => { worker?.terminate(); worker = null; };

  const hash = (id) => readCodeFile(dirOf(id).dir).hash;
  const kindIs = (id, kind) => readCodeFile(dirOf(id).dir).kind === kind;
  return { hash, kindIs, enough, read, write, edit, diff, frame, report, waitReport, broken, compile, downloadName, importable, restorable, close, files, sibling, whole, libs: libsOf };
}
