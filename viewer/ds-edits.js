// OpenRender design systems: the edits a person makes on the page, each a small change to tokens.json (or to
// design-system.json) as an object. An edit is made on the copy it is given and again on a newer one when somebody
// else wrote meanwhile (ds-saves.js), so it names what it changes and touches nothing else. One that can't be made
// throws, with the words for the person, before it has changed anything. No DOM.

import { cleanName, parseTokens } from "./ds-compile.js";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const gone = (name) => { throw new Error(`${name} isn't there any more`); };
const odd = (where, as) => { throw new Error(`The page can't change ${where} in tokens.json as it is written. Ask your agent to write it as ${as}.`); };

// ---------- reading

// A family's tokens: {tokens: [...]}, or the list by itself.
const tokensIn = (raw, fam) => (Array.isArray(raw[fam]) ? raw[fam] : isObj(raw[fam]) && Array.isArray(raw[fam].tokens) ? raw[fam].tokens : []);
// A name as a person types it, made into one a token can have (a CSS variable's): "Moss green" is Moss-green, "Café" Cafe.
// null when nothing is left of it.
export const typedName = (t) => cleanName(t) || cleanName(String(t ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[^A-Za-z0-9]+|-+$/g, "").slice(0, 60));
const named = (list, name) => list.filter((t) => cleanName(t?.name) === name);
// The token the page shows under a name. Of several with one name it is the first with a value that can be used
// (of colours, the first).
export function tokenOf(raw, fam, name) {
  const same = named(tokensIn(raw, fam), name);
  if (same.length < 2 || fam === "color") return same[0] || null;
  const shows = (t) => { const m = parseTokens({ color: { themes: raw.color?.themes }, [fam]: { tokens: [t] } }); return (fam === "shadow" ? m.shadow?.tokens : ["spacing", "radius"].includes(fam) ? m[fam] : m.others[0]?.tokens)?.length; };
  return same.find(shows) || same[0];
}
const stylesIn = (raw) => (Array.isArray(raw.type?.groups) ? raw.type.groups : []).flatMap((g) => (Array.isArray(g?.styles) ? g.styles.map((s) => ({ g, s })) : []));
export const styleOf = (raw, name) => stylesIn(raw).find(({ s }) => cleanName(s?.name) === name)?.s || null;
export function usedNames(raw) {
  const out = new Set();
  for (const k of Object.keys(raw)) if (k !== "type") for (const t of tokensIn(raw, k)) { const n = cleanName(t?.name); if (n) out.add(n); }
  return out;
}
const free = (used, stem) => { let i = 1; while (used.has(`${stem}-${i}`)) i++; return `${stem}-${i}`; };
export const freshName = (raw, stem) => free(usedNames(raw), stem);
const styleNames = (raw) => new Set(stylesIn(raw).map(({ s }) => cleanName(s?.name)));
export const freshStyle = (raw) => free(styleNames(raw), "style");
// "{ink}", "{ ink }" and "{--ink}" all name ink.
const aliasOf = (v) => (typeof v === "string" && /^\{[^{}]+\}$/.test(v.trim()) ? cleanName(v.trim().slice(1, -1)) : null);
const themeId = (t) => cleanName(isObj(t) ? t.id : t)?.toLowerCase() || null;
const themeIds = (raw) => { const ids = (Array.isArray(raw.color?.themes) ? raw.color.themes : []).map(themeId).filter(Boolean); return ids.length ? [...new Set(ids)] : ["light"]; };

// ---------- what an edit writes into: made when it is missing, refused when it holds something the page can't read

function tokensOf(raw, fam) {
  const v = raw[fam];
  if (v == null) raw[fam] = { tokens: [] };
  else if (Array.isArray(v)) raw[fam] = { tokens: v };
  else if (isObj(v) && v.tokens == null && Object.keys(v).every((k) => ["note", "themes", "tokens"].includes(k))) v.tokens = [];
  else if (!isObj(v) || !Array.isArray(v.tokens)) odd(fam, '{"tokens": [{"name", "value", "usage"}]}');
  if (fam === "color" && raw.color.themes == null) raw.color.themes = [{ id: "light", name: "Light" }];
  return raw[fam].tokens;
}
function themesOf(raw) {
  if (isObj(raw.color) && raw.color.themes != null && !Array.isArray(raw.color.themes)) odd("color.themes", '[{"id": "light", "name": "Light"}]');
  tokensOf(raw, "color");
  return raw.color.themes;
}
function typeOf(raw, part) {
  if (raw.type != null && !isObj(raw.type)) odd("type", "{fonts, families, groups}");
  const v = raw.type?.[part];
  if (part === "families" ? v != null && !isObj(v) : v != null && !Array.isArray(v)) odd(`type.${part}`, part === "families" ? '{"sans": "a font stack"}' : "a list");
  raw.type ??= {};
  return raw.type[part] ??= part === "families" ? {} : [];
}

// ---------- tokens

// A new token. Its name may have been taken since: then it gets the next free one, unless it is this very token.
export function addToken(raw, fam, tok, stem) {
  const list = tokensOf(raw, fam);
  if (named(list, tok.name).some((t) => JSON.stringify(t) === JSON.stringify(tok))) return;
  list.push(usedNames(raw).has(tok.name) ? { ...tok, name: freshName(raw, stem) } : { ...tok });
}
// Takes out the one the page shows; another with its name stays. Returns {tok, at} for putBack.
export function removeToken(raw, fam, name) {
  const t = tokenOf(raw, fam, name);
  if (!t) return null;
  const list = tokensOf(raw, fam), at = list.indexOf(t);
  list.splice(at, 1);
  return { tok: t, at, twin: named(list, name).length > 0 };
}
export function putBack(raw, fam, { tok, at, twin }) {
  const list = tokensOf(raw, fam);
  if (named(list, cleanName(tok.name)).some((t) => JSON.stringify(t) === JSON.stringify(tok))) return;
  if (!twin && usedNames(raw).has(cleanName(tok.name))) throw new Error(`${cleanName(tok.name)} is used already`);
  list.splice(Math.min(at, list.length), 0, tok);
}
// What still says a renamed token's old name (a design, a deck) goes on finding it: the token keeps the names it had
// (ds-compile.js olds). Renamed back to one of them, it has that one again and nothing is kept of the rename.
function keepOld(t, name, to) {
  const was = (Array.isArray(t.renamedFrom) ? t.renamedFrom : []).filter((n) => typeof n === "string"), back = was.map(cleanName).lastIndexOf(to);
  const now = back >= 0 ? was.slice(0, back) : [...was, name];
  if (now.length) t.renamedFrom = now; else delete t.renamedFrom;
}
// The colours that name a renamed colour follow it.
export function renameToken(raw, fam, name, to) {
  const t = tokenOf(raw, fam, name), used = usedNames(raw).has(to);
  if (!t && used) return;          // renamed already
  if (!t) gone(name);
  if (used) throw new Error(`${to} is used already`);
  tokensOf(raw, fam);
  t.name = to;
  keepOld(t, name, to);
  if (fam !== "color") return;
  for (const c of raw.color.tokens) {
    if (aliasOf(c?.value) === name) c.value = `{${to}}`;
    else if (isObj(c?.value)) for (const k of Object.keys(c.value)) if (aliasOf(c.value[k]) === name) c.value[k] = `{${to}}`;
  }
}
export function setPlain(raw, fam, name, v) {
  const t = tokenOf(raw, fam, name) || gone(name);
  tokensOf(raw, fam);
  t.value = v;
}
// A value per theme (undefined takes it out): a plain string while only the first theme has one, else {theme: value}.
export function setValue(raw, fam, name, th, v) {
  const t = tokenOf(raw, fam, name) || gone(name);
  tokensOf(raw, fam);
  const ids = themeIds(raw), first = ids[0];
  const val = isObj(t.value) ? { ...t.value } : t.value != null ? { [first]: t.value } : {};
  for (const k of Object.keys(val)) if (k.toLowerCase() === th && k !== th) delete val[k];
  if (v === undefined) delete val[th]; else val[th] = v;
  const keys = Object.keys(val);
  t.value = keys.length === 1 && keys[0] === first && ids.length === 1 ? val[first] : val;
}
// A token's usage, or a type style's (fam "style").
export function setUsage(raw, fam, name, text) {
  const t = (fam === "style" ? styleOf(raw, name) : tokenOf(raw, fam, name)) || gone(name);
  if (fam !== "style") tokensOf(raw, fam);
  t.usage = text;
}

// ---------- themes

export function addTheme(raw, id, name) {
  const list = themesOf(raw);
  if (!list.some((t) => themeId(t) === id)) list.push({ id, name });
}
export function renameTheme(raw, id, name) {
  const list = themesOf(raw), i = list.findIndex((t) => themeId(t) === id);
  if (i < 0) gone(id);
  if (isObj(list[i])) list[i].name = name; else list[i] = { id, name };
}
// Its colour and shadow values go too.
export function removeTheme(raw, id) {
  themesOf(raw);
  raw.color.themes = raw.color.themes.filter((t) => themeId(t) !== id);
  for (const fam of ["color", "shadow"]) for (const t of tokensIn(raw, fam)) if (isObj(t?.value)) for (const k of Object.keys(t.value)) if (k.toLowerCase() === id) delete t.value[k];
}

// ---------- type

// The group at place gi as the page counts them, found by its name when the list changed.
function groupAt(raw, gi, name) {
  const list = typeOf(raw, "groups").filter(isObj), is = (g) => (typeof g?.name === "string" && g.name.trim() ? g.name.trim() : "Styles") === name;
  return is(list[gi]) ? list[gi] : list.find(is) || null;
}
export function addStyle(raw, style, gi, group) {
  const same = styleOf(raw, style.name);
  if (same && JSON.stringify(same) === JSON.stringify(style)) return;
  const list = typeOf(raw, "groups");
  let g = groupAt(raw, gi, group) || list.find(isObj);
  if (g && g.styles != null && !Array.isArray(g.styles)) odd(`the styles of ${g.name || "a type group"}`, "a list");
  if (!g) { const fam = isObj(raw.type.families) && Object.keys(raw.type.families)[0]; list.push(g = { name: "Text", ...(fam ? { family: fam } : {}), styles: [] }); }
  (g.styles ??= []).push(same ? { ...style, name: freshStyle(raw) } : { ...style });
}
export function setStyle(raw, name, k, v) {
  const s = styleOf(raw, name);
  if (k === "name") {
    if (v === name) return;
    const used = styleNames(raw).has(v);
    if (!s && used) return;          // renamed already
    if (s && used) throw new Error(`${v} is used already`);
  }
  if (!s) gone(name);
  if (v === undefined) delete s[k]; else s[k] = v;
  if (k === "name") keepOld(s, name, v);
}
export function removeStyle(raw, name) {
  for (const { g, s } of stylesIn(raw)) if (cleanName(s?.name) === name) { g.styles.splice(g.styles.indexOf(s), 1); return; }
}
export function removeGroup(raw, gi, name) {
  const g = groupAt(raw, gi, name);
  if (g) raw.type.groups.splice(raw.type.groups.indexOf(g), 1);
}
// A family is shown by its key in small letters, however the file writes it; of two the last counts.
const familyKey = (raw, key) => Object.keys(isObj(raw.type?.families) ? raw.type.families : {}).filter((k) => cleanName(k)?.toLowerCase() === key).at(-1);
export function setFamily(raw, key, stack) { typeOf(raw, "families")[familyKey(raw, key) ?? key] = stack; }
export function removeFamily(raw, key) { const k = familyKey(raw, key); if (k != null) delete raw.type.families[k]; }
export function removeFont(raw, file) {
  if (!Array.isArray(raw.type?.fonts)) return;
  const at = (f) => { const p = typeof f?.file === "string" ? f.file.trim().replace(/^\.\//, "") : ""; return p && !p.includes("/") ? `fonts/${p}` : p; };
  raw.type.fonts = raw.type.fonts.filter((f) => at(f) !== file);
}

// ---------- design-system.json: the sets of assets

const inOrder = (idx, g) => { const l = Array.isArray(idx.groups) ? idx.groups : []; idx.groups = l.includes(g) ? l : [...l, g]; };
export function addSet(idx, g) {
  inOrder(idx, g);
  idx.assetGroups = { ...(isObj(idx.assetGroups) ? idx.assetGroups : {}), [g]: { name: g, tile: "m", ...(idx.assetGroups?.[g] || {}) } };
}
export function setTile(idx, g, tile) {
  inOrder(idx, g);
  idx.assetGroups = { ...(isObj(idx.assetGroups) ? idx.assetGroups : {}), [g]: { name: g, ...(idx.assetGroups?.[g] || {}), tile } };
}
export function removeSet(idx, g) {
  if (Array.isArray(idx.groups)) idx.groups = idx.groups.filter((x) => x !== g);
  if (isObj(idx.assetGroups)) delete idx.assetGroups[g];
}

// ---------- files dropped on the page

export const safeName = (n) => String(n).replace(/[\\/:*?"<>|\0]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
const FONT = /\.(woff2?|ttf|otf)$/i;
// Where each file goes: fonts to fonts/, a folder to its own set, the rest to the set they were dropped on. A set is
// flat: files of one name from different folders inside it take their folder's name in front, so each is kept.
// list: [{file, dirs: the folders it was in, the dropped one first}]
export function dropPaths(list, set = null) {
  const out = list.map(({ file, dirs = [] }) => ({ file, dirs, at: FONT.test(file.name) ? "fonts" : ["assets", dirs[0] ? safeName(dirs[0]) : set].filter(Boolean).join("/"), name: safeName(file.name) }));
  const key = (x) => `${x.at}/${x.name}`.toLowerCase();
  const count = new Map();
  for (const x of out) count.set(key(x), (count.get(key(x)) || 0) + 1);
  for (const x of out) if (count.get(key(x)) > 1) { const inside = x.dirs.slice(x.at === "fonts" ? 0 : 1); if (inside.length) x.name = safeName([...inside, x.name].join("-")); }
  const taken = new Set();
  for (const x of out) {
    const m = /^(.*?)(\.[^.]*)?$/.exec(x.name);
    for (let i = 2; taken.has(key(x)); i++) x.name = `${m[1]}-${i}${m[2] || ""}`;
    taken.add(key(x));
  }
  return out.map((x) => ({ file: x.file, path: `${x.at}/${x.name}` }));
}
