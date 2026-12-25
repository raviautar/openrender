// OpenRender tweaks: controls an agent defines for a design so people can try variations (a brand colour, a
// corner radius, density, dark mode). Kept in project/tweaks.json next to canvas.json:
//
//   {v: 1, tweaks: [tweak], values: {id: value}}      values: what the person turned them to (Reset clears them)
//   tweak: {id, label, type: "color" | "number" | "select" | "toggle" | "text", value, var?, min?, max?, step?, unit?,
//           options?: ["a", "b"] or [{label, value}]}
//
// Each tweak sets the CSS custom property --<var> (var defaults to the id) on every board of the design, so a board
// opts in with var(--accent, #2f6bff). A number gets its unit (px, say); a toggle sets 1 or 0. Toggles and selects
// also set data-<var> on <html>, so a board can say html[data-dark="true"] .screen { ... }.
// Plain JavaScript, no imports: the server (lib/store.mjs), the board shim and the page share it.

export const TWEAK_TYPES = ["color", "number", "select", "toggle", "text"];
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const MAX = 40;

export class TweakError extends Error {}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

function optionList(opts, i) {
  if (!Array.isArray(opts) || !opts.length) throw new TweakError(`tweak ${i + 1}: a select needs options, e.g. ["compact", "cosy"]`);
  return opts.slice(0, 50).map((o) => {
    if (typeof o === "string" || isNum(o)) return { label: String(o), value: String(o) };
    if (o && typeof o === "object" && o.value != null) return { label: String(o.label ?? o.value), value: String(o.value) };
    throw new TweakError(`tweak ${i + 1}: options are strings or {label, value}`);
  });
}

// A tweak's value, made to fit its type (null when it can't).
export function fitValue(t, v) {
  switch (t.type) {
    case "number": {
      let n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
      if (!isNum(n)) return null;
      if (isNum(t.min)) n = Math.max(t.min, n);
      if (isNum(t.max)) n = Math.min(t.max, n);
      return n;
    }
    case "toggle": return v === true || v === "true" || v === 1 ? true : v === false || v === "false" || v === 0 ? false : null;
    case "select": return t.options.some((o) => o.value === String(v)) ? String(v) : null;
    case "color": return typeof v === "string" && v.trim() && !/[;{}<>]/.test(v) ? v.trim().slice(0, 80) : null;
    default: return typeof v === "string" && !/[;{}<>]/.test(v) ? v.slice(0, 200) : null;
  }
}

// The list an agent gives, checked and in the shape the file keeps.
export function normalizeTweaks(list) {
  if (!Array.isArray(list)) throw new TweakError("tweaks is a list: [{id, label, type, value, ...}]");
  if (list.length > MAX) throw new TweakError(`at most ${MAX} tweaks`);
  const ids = new Set();
  return list.map((raw, i) => {
    if (!raw || typeof raw !== "object") throw new TweakError(`tweak ${i + 1} is not an object`);
    const id = String(raw.id ?? "");
    if (!NAME.test(id)) throw new TweakError(`tweak ${i + 1}: id is letters, digits, - or _, starting with a letter`);
    if (ids.has(id)) throw new TweakError(`tweak ${id} is there twice`);
    ids.add(id);
    const type = raw.type ?? "text";
    if (!TWEAK_TYPES.includes(type)) throw new TweakError(`tweak ${id}: type is one of ${TWEAK_TYPES.join(", ")}`);
    const t = { id, label: String(raw.label ?? id).slice(0, 80), type };
    const v = raw.var != null ? String(raw.var).replace(/^--/, "") : id;
    if (!NAME.test(v)) throw new TweakError(`tweak ${id}: var is a CSS custom property name, like accent for --accent`);
    t.var = v;
    if (type === "number") {
      for (const k of ["min", "max", "step"]) if (raw[k] != null) { if (!isNum(raw[k])) throw new TweakError(`tweak ${id}: ${k} must be a number`); t[k] = raw[k]; }
      if (raw.unit != null) { if (!/^[a-z%]{0,5}$/i.test(String(raw.unit))) throw new TweakError(`tweak ${id}: unit is px, rem, %, ...`); t.unit = String(raw.unit); }
    }
    if (type === "select") t.options = optionList(raw.options, i);
    if (raw.description != null) t.description = String(raw.description).slice(0, 200);
    const value = fitValue(t, raw.value);
    if (value == null) {
      if (type === "select") t.value = t.options[0].value;
      else if (type === "toggle") t.value = false;
      else if (type === "number" && raw.value == null) t.value = isNum(t.min) ? t.min : 0;
      else throw new TweakError(raw.value === undefined ? `tweak ${id}: value is needed: where it starts` : `tweak ${id}: value ${JSON.stringify(raw.value)} does not fit a ${type}`);
    } else t.value = value;
    return t;
  });
}

// The file as read (a bare list from an agent's write_file counts too), checked; a bad file reads as none.
export function readTweaksFile(json) {
  let tweaks = [], values = {};
  try {
    const raw = Array.isArray(json) ? { tweaks: json } : json || {};
    tweaks = normalizeTweaks(raw.tweaks || []);
    for (const t of tweaks) {
      const v = raw.values?.[t.id];
      if (v === undefined) continue;
      const f = fitValue(t, v);
      if (f != null) values[t.id] = f;
    }
  } catch { tweaks = []; values = {}; }
  return { v: 1, tweaks, values };
}

export const valueOf = (t, values = {}) => (values[t.id] !== undefined ? fitValue(t, values[t.id]) ?? t.value : t.value);

// What the shim sets on <html>: {vars: {name: css value}, attrs: {name: text}}.
export function cssOf(tweaks, values = {}) {
  const vars = {}, attrs = {};
  for (const t of tweaks || []) {
    const v = valueOf(t, values);
    if (t.type === "number") vars[t.var] = `${v}${t.unit || ""}`;
    else if (t.type === "toggle") { vars[t.var] = v ? "1" : "0"; attrs[t.var] = v ? "true" : "false"; }
    else {
      vars[t.var] = String(v);
      if (t.type === "select") attrs[t.var] = String(v);
    }
  }
  return { vars, attrs };
}

// What the person turns the tweaks to, on its way to the server: a moment after the last turn, the newest of each, again
// while the server can't be reached, and at once when the page goes. say(message): told once while it can't be saved.
export function tweakSaver({ url, client, say, wait = 250, again = 3000, patience = 20000 }) {
  let next = null, going = null, timer = null, told = false;
  const over = (a, b) => (!a || b.reset ? b : { ...a, values: { ...a.values, ...b.values } });
  const put = (body, more = {}) => fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, client }), ...(typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(patience) } : {}), ...more });
  async function send() {
    clearTimeout(timer);
    if (going || !next) return;
    going = next;
    next = null;
    let left = null, why = "";
    try {
      const res = await put(going), j = await res.json().catch(() => null);
      if (res.ok) told = false;
      else if (res.status < 500) say(`Not saved: ${j?.error || "something went wrong"}`);
      else { left = going; why = j?.error || "something went wrong"; }
    } catch { left = going; why = "OpenRender can't be reached"; }
    going = null;
    if (left) {
      next = next ? over(left, next) : left;
      if (!told) { told = true; say(`Not saved yet: ${why}. Trying again.`); }
    }
    if (next) timer = setTimeout(send, left ? again : wait);
  }
  function save(body) {
    body = { ...(body.reset ? { reset: true } : {}), values: body.values || {} };
    next = next ? over(next, body) : body;
    if (going) return;
    clearTimeout(timer);
    timer = setTimeout(send, body.reset ? 0 : wait);
  }
  function leave() {
    const body = going && next ? over(going, next) : going || next;
    clearTimeout(timer);
    if (body) put(body, { keepalive: true }).catch(() => {});
  }
  return { save, leave };
}
