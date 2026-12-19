// OpenRender: the page's side of the files a render keeps (window.openrender.files in viewer/render-bridge.js). The
// server (lib/runtime-files.mjs) holds them, decides what each one is and checks every permission again; render-host.js
// checks whose message it is and draws the question.
//
// Uploads belong to the page, not to the frame that asked: a frame swapped after an edit doesn't end them, the new one
// hears of them through onChange, and the person is told of those that couldn't finish with nobody left to tell.

import { toast } from "./ui.js";
import { previewOf } from "./file-preview.js";
import { CLIENT, Refusal, SILENT, call, callJson, clean, many, refusalOf, runtimeUrl, sizeWords, visitorHeader } from "./render-call.js";

const enc = encodeURIComponent;
const FILE_MAX = 20 * 1024 * 1024, SVG_MAX = 2 * 1024 * 1024;
const AWAY_MS = [1000, 2500];        // and one that doesn't answer, after these waits
const BUSY_MS = 30000;               // how long a busy server is tried again
const SWAP_MS = 5000;                // how long an upload waits for the frame of the changed code
const FID = /^f[a-z0-9]{15}$/;
const NOT_LET = "The person hasn't let this render keep files. Ask with files.list({ask: true}) from a click.";
const NO_FILE = "That file isn't here, or isn't yours to open.";
const cancelled = () => new Refusal("cancelled", "Adding the file was cancelled.");
const noFile = () => new Refusal("no_file", NO_FILE);

// So many at a time, the rest in line. A browser opens six connections to one server: two uploads and three small calls
// leave one for the page's own saves. Pictures are drawn one at a time, since a photo takes much memory while it is.
function lane(atOnce) {
  let on = 0;
  const line = [];
  const next = () => { while (on < atOnce && line.length) { on++; line.shift()(); } };
  return (fn, signal) => new Promise((resolve, reject) => {
    const off = () => { const i = line.indexOf(go); if (i >= 0) { line.splice(i, 1); reject(cancelled()); } };
    const go = () => { signal?.removeEventListener("abort", off); Promise.resolve().then(fn).then(resolve, reject).finally(() => { on--; next(); }); };
    if (signal?.aborted) return reject(cancelled());
    signal?.addEventListener("abort", off);
    line.push(go);
    next();
  });
}
const uploads = lane(2), small = lane(3), drawing = lane(1);

const pause = (ms, signal) => new Promise((resolve, reject) => {
  const off = () => { clearTimeout(t); reject(cancelled()); };
  const t = setTimeout(() => { signal?.removeEventListener("abort", off); resolve(); }, ms);
  signal?.addEventListener("abort", off, { once: true });
});

// What the page knows of one render. frames: the ones that run it now, the newest last. turn: goes up when the
// permission ended, so what was in line under it isn't sent.
const renders = new Map();
const renderOf = (id) => { if (!renders.has(id)) renders.set(id, { frames: new Set(), jobs: 0, turn: 0, lost: [], known: new Map(), making: new Map(), none: new Set() }); return renders.get(id); };

let going = 0;
const stay = (e) => { e.preventDefault(); e.returnValue = ""; };
function begin(R) { R.jobs++; if (going++ === 0) addEventListener("beforeunload", stay); }
function end(R) {
  if (--going === 0) removeEventListener("beforeunload", stay);
  if (--R.jobs || !R.lost.length) return;
  const lost = R.lost.splice(0), why = lost.find((e) => !ENDED.has(e.code));
  toast(`${many(lost.length, "file")} ${lost.length === 1 ? "wasn't" : "weren't"} kept${why ? `: ${why.message}` : `, because the render changed. Add ${lost.length === 1 ? "it" : "them"} again.`}`, { error: true, ms: 10000 });
}
const ENDED = new Set(["changed", "not_allowed", "cancelled", "denied"]);

// A folder dropped with the files, or one that was moved after it was picked: the browser fails as it would without a server.
export async function whyNotRead(file) {
  try { await file.slice(0, 1).arrayBuffer(); return null; } catch { return `${clean(file.name) || "The file"} can't be read. A folder can't be kept, and a file that was moved has to be picked again.`; }
}

// One try to send a file. XMLHttpRequest, since fetch doesn't say how far an upload is.
function post(id, { file, name, shared, hash, signal, onSent }) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    const off = () => x.abort();
    const done = (fn, v) => { signal.removeEventListener("abort", off); fn(v); };
    x.open("POST", runtimeUrl(id, `/files?${new URLSearchParams({ scope: shared ? "shared" : "personal", name, hash, client: CLIENT })}`));
    for (const [k, v] of Object.entries({ "content-type": "application/octet-stream", ...visitorHeader() })) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => onSent(Math.min(file.size, e.loaded));
    x.onload = () => {
      let j = null;
      try { j = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300 && j?.id) done(resolve, j); else done(reject, refusalOf(x.status, j));
    };
    x.onerror = () => whyNotRead(file).then((why) => done(reject, Object.assign(new Refusal("failed", why || `${clean(name) || "The file"} wasn't kept: ${SILENT}`), { away: !why })));
    x.onabort = () => done(reject, cancelled());
    signal.addEventListener("abort", off);
    x.send(file);
  });
}

// What stands for a file the server hasn't seen, in a run with nobody there: only as far as a render can tell.
const PICTURE = /^image\/(png|jpeg|gif|webp|avif|heic)$/;

// One frame's calls. running: its code's hash; live: the newest code, and not read-only; permit: asks the person;
// refused: whether they said no; save: asks and saves a file to the person's computer; tell(shared): its onChange;
// trial: nobody is there, "saved" or "empty".
export function attachFiles({ id, running, live, trial, permit, refused, save, tell }) {
  const R = renderOf(id), me = { running, tell, gone: false };
  if (live && !trial) R.frames.add(me);
  const { known } = R;
  let allowed = null, turn = 0;      // the check on its way or passed, for the uploads of this moment
  let seen = null;                   // whether the render may keep files, as its last list was told

  // Without a yes nothing opens, and these calls don't ask for one.
  const tidy = (e) => (e.code === "ask_files" ? new Refusal("not_allowed", NOT_LET) : e);
  const at = (fid, more = "") => `/files/${fid}${more}?hash=${enc(running())}`;
  const idOf = (v) => (typeof v.id === "string" && FID.test(v.id) ? v.id : null);

  async function listOf(shared, signal) {
    let r;
    try { r = await callJson(id, "GET", `/files?scope=${shared ? "shared" : "personal"}&hash=${enc(running())}`, undefined, signal); } catch (e) {
      if (e.code !== "ask_files") throw e;
      r = { access: "ask" };
    }
    const files = r.files || [];
    for (const f of files) known.set(f.id, f);
    const access = r.access || "yes";
    seen = access === "yes";
    return { files, shared, access: access === "ask" && refused() ? "no" : access, kept: r.kept ?? files.length, used: r.used || 0, room: r.room || 0 };
  }
  // Asked of the server once for what is added together: a yes may have been taken back on another page since.
  function mayKeep(signal) {
    if (turn !== R.turn || R.jobs === 1) { allowed = null; turn = R.turn; }
    return (allowed ||= (async () => {
      // "no" from the server is a visitor the owner hasn't let in, or code just changed: sending says which.
      const { access } = await listOf(false, signal);
      if (access === "ask" || (access === "no" && refused())) await permit();
    })().catch((e) => { allowed = null; throw e; }));
  }
  // Sent until it's there: again while the server is busy or was away for a moment (the same file twice is one), and
  // with the new code's hash when an edit came between.
  async function send(job) {
    let busy = 0, away = 0;
    for (let n = 1; ; n++) {
      if (job.turn !== R.turn) throw new Refusal("not_allowed", NOT_LET);
      const hash = ([...R.frames].at(-1) || me).running();
      try { return await post(id, { ...job, hash }); } catch (e) {
        if (e.code === "ask_files") { R.turn++; throw tidy(e); }
        if (e.code === "busy" && Date.now() - (busy ||= Date.now()) < BUSY_MS) { await pause(Math.min(2000, 200 * n), job.signal); continue; }
        if (e.away && away < AWAY_MS.length) { await pause(AWAY_MS[away++], job.signal); continue; }
        if (e.code !== "changed") throw e;
        const end = Date.now() + SWAP_MS, fresh = () => [...R.frames].at(-1)?.running() ?? hash;
        while (fresh() === hash && Date.now() < end) await pause(100, job.signal);
        if (fresh() === hash) throw e;
      }
    }
  }
  function tellOthers(shared) { for (const f of R.frames) if (f !== me || me.gone) f.tell(shared); }

  // The preview of one picture, made here and kept by the server. One at a time, and never twice.
  function make(fid, read) {
    if (!R.making.has(fid)) R.making.set(fid, drawing(async () => {
      const b = await previewOf(await read());
      if (!b) R.none.add(fid); else if (!trial) await call(id, "PUT", at(fid, "/preview"), b).catch(() => {});
      return b;
    }).catch(() => null).finally(() => R.making.delete(fid)));
    return R.making.get(fid);
  }
  async function bytes(fid, signal) {
    try {
      const res = await call(id, "GET", at(fid), undefined, signal);
      const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("content-disposition") || "");
      let name = known.get(fid)?.name;
      try { name ||= decodeURIComponent(m[1]); } catch {}
      return new File([await res.blob()], name || "file", { type: res.headers.get("x-openrender-type") || "" });
    } catch (e) { throw e instanceof Refusal ? tidy(e) : signal?.aborted ? new Refusal("cancelled", "It was cancelled.") : new Refusal("failed", "The file broke off on its way."); }
  }

  function checked(v) {
    const file = v.file;
    if (!(file instanceof Blob)) throw new Refusal("bad_request", "files.add takes one File or Blob, as pickFiles gives them.");
    const name = (typeof v.name === "string" && v.name ? v.name : typeof file.name === "string" ? file.name : "").slice(0, 400) || "file", said = clean(name) || "The file";
    if (!file.size) throw new Refusal("empty", `${said} is empty.`);
    if (file.size > FILE_MAX) throw new Refusal("too_big", `${said} is ${sizeWords(file.size, { up: true })}. A file can be at most 20 MB.`);
    return { file, name, shared: v.shared === true };
  }

  const handlers = {
    "files.add": async (v, signal, onChunk) => {
      const job = { ...checked(v), signal };
      let last = 0;
      job.onSent = (n) => { if (n < job.file.size && Date.now() - last < 100) return; last = Date.now(); onChunk(String(n)); };
      begin(R);
      let started = false;
      try {
        await mayKeep(signal);
        if (signal.aborted) throw cancelled();
        job.turn = R.turn;
        const f = await uploads(() => { started = true; return send(job); }, signal);
        onChunk(String(job.file.size));
        known.set(f.id, f);
        if (f.picture && !f.already) make(f.id, () => job.file);
        tellOthers(job.shared);
        return f;
      } catch (e) {
        // Cancelled as it landed: the server may have it all the same, so the render looks again.
        if (signal.aborted) { if (started) setTimeout(() => tell(job.shared), 500); } else if (me.gone) R.lost.push(e);
        throw e;
      } finally { end(R); }
    },
    "files.list": async (v, signal) => {
      const shared = v.shared === true;
      if (!live) {
        const i = await callJson(id, "GET", "", undefined, signal).catch(() => null);
        return { files: [], shared, access: "no", kept: i?.files?.[shared ? "shared" : "personal"]?.files || 0, used: 0, room: 0 };
      }
      const r = await small(() => listOf(shared, signal), signal);
      if (r.access !== "ask" || v.ask !== true || trial) return r;
      try { await permit(); } catch (e) { if (e.code !== "denied") throw e; return { ...r, access: "no" }; }
      return small(() => listOf(shared, signal), signal);
    },
    "files.get": async (v, signal) => {
      const fid = idOf(v);
      if (!fid) throw noFile();
      return small(() => bytes(fid, signal), signal);
    },
    "files.preview": async (v, signal) => {
      const fid = idOf(v);
      if (!fid) return null;
      return small(async () => {
        if (R.making.has(fid)) return R.making.get(fid);
        if (R.none.has(fid) || known.get(fid)?.picture === false) return null;
        try { return await (await call(id, "GET", at(fid, "/preview"), undefined, signal)).blob(); } catch (e) {
          if (e.code === "no_file") return null;
          if (e.code !== "no_preview") throw e instanceof Refusal ? tidy(e) : new Refusal("failed", "That didn't work.");
        }
        if (!known.has(fid)) { await listOf(false, signal); if (!known.has(fid)) await listOf(true, signal); }
        // Only who may also delete it: for a picture of somebody else's a visitor would read the whole file.
        const f = known.get(fid);
        return f?.picture && f.canDelete ? make(fid, () => bytes(fid)) : null;
      }, signal);
    },
    "files.save": async (v, signal) => {
      const f = await handlers["files.get"](v, signal);
      return { saved: !!save && (await save(f)) === true };
    },
    "files.delete": async (v, signal) => {
      const fid = idOf(v);
      if (!fid) return { id: String(v.id ?? "").slice(0, 64), deleted: false };
      return small(async () => {
        try {
          const r = await callJson(id, "DELETE", `${at(fid)}&client=${CLIENT}`, undefined, signal);
          tellOthers(known.get(fid)?.shared === true);
          known.delete(fid);
          return { id: fid, deleted: r.deleted !== false };
        } catch (e) { if (e.code === "no_file") return { id: fid, deleted: false }; throw tidy(e); }
      }, signal);
    },
  };

  return {
    handlers: trial ? trialFiles(trial === "saved" ? { ...handlers } : null, checked) : handlers,
    detach() { me.gone = true; R.frames.delete(me); },
    onEvent(evt) {
      if (evt.change === "files" && evt.client !== CLIENT) { if (evt.scope !== "shared") tell(false); if (evt.scope !== "personal") tell(true); }
      // Allowed or taken back on another page: the render lists again. Not when its code is the old one, about to be swapped.
      if (evt.change === "permissions" && seen !== null && live && !trial) callJson(id, "GET", "").then((i) => {
        if (i.code?.hash !== running() || !!i.files?.allowed === seen) return;
        seen = !!i.files?.allowed;
        tell(false); tell(true);
      }, () => {});
    },
  };
}

// Files for a run with nobody there. saved: the calls that read what is kept, or null to start empty. What the render
// adds and deletes is known in this page only, over that, and never sent.
function trialFiles(saved, checked) {
  const added = new Map(), gone = new Set();
  const there = (v) => { if (gone.has(v.id) || (!saved && !added.has(v.id))) throw noFile(); };
  return {
    "files.add": async (v, signal, onChunk) => {
      const { file, name, shared } = checked(v);
      if (/svg/.test(file.type) && file.size > SVG_MAX) throw new Refusal("too_big", `${clean(name)} is ${sizeWords(file.size, { up: true })}. An SVG can be at most 2 MB.`);
      const id = `f${Array.from(crypto.getRandomValues(new Uint8Array(15)), (x) => (x % 36).toString(36)).join("")}`;
      const entry = { id, name, type: file.type || "application/octet-stream", size: file.size, at: new Date().toISOString(), shared, by: "you", canDelete: true, picture: PICTURE.test(file.type) };
      added.set(id, { entry, file });
      onChunk(String(file.size));
      return entry;
    },
    "files.list": async (v, signal) => {
      const shared = v.shared === true, mine = [...added.values()].map((a) => a.entry).filter((e) => e.shared === shared).reverse();
      const r = saved ? await saved["files.list"]({ shared }, signal) : { files: [], shared, access: "yes", kept: 0, used: 0, room: 1e9 };
      const files = [...mine, ...r.files.filter((f) => !gone.has(f.id))];
      return { ...r, files, ...(r.access === "yes" || added.size ? { access: "yes", kept: files.length } : {}) };
    },
    "files.get": async (v, signal) => { there(v); const a = added.get(v.id); return a ? new File([a.file], a.entry.name, { type: a.entry.type }) : saved["files.get"](v, signal); },
    "files.preview": async (v, signal) => {
      try { there(v); } catch { return null; }
      const a = added.get(v.id);
      return a ? (a.entry.picture ? drawing(() => previewOf(a.file)) : null) : saved["files.preview"](v, signal);
    },
    "files.save": async (v) => { there(v); return { saved: false }; },
    "files.delete": async (v) => {
      const had = added.delete(v.id) || (!!saved && !gone.has(v.id) && typeof v.id === "string" && (await Promise.all([saved["files.list"]({ shared: false }), saved["files.list"]({ shared: true })])).some((r) => r.files.some((f) => f.id === v.id)));
      if (had) gone.add(v.id);
      return { id: String(v.id ?? "").slice(0, 64), deleted: had };
    },
  };
}
