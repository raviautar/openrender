// What a screen reader is given of an element in the fake page: one line per thing, role, name, state.
// Not a browser: names follow the usual order (aria-labelledby, aria-label, label, alt, words inside, title).
// What CSS alone hides or draws (display:none in a media query, ::before, opacity) is not known here.
const NAMED_BY_WORDS = new Set(["button", "link", "heading", "tab", "option", "menuitem", "menuitemradio", "checkbox", "radio", "switch", "cell", "columnheader", "rowheader", "summary", "tooltip", "treeitem"]);
const FLAT = new Set(["button", "img", "checkbox", "option", "tab", "menuitem", "menuitemradio", "radio", "switch", "separator"]);
export function roleOf(el) {
  const r = el.getAttribute("role"); if (r) return r;
  const t = el.tagName, type = (el.getAttribute("type") || "").toLowerCase();
  if (t === "INPUT") return { checkbox: "checkbox", radio: "radio", search: "searchbox", number: "spinbutton", file: "file" }[type] || "textbox";
  if (t === "A") return el.hasAttribute("href") ? "link" : "";
  if (t === "IMG") return el.getAttribute("alt") === "" && !el.getAttribute("aria-label") ? "none" : "img";
  if (t === "TH") return el.getAttribute("scope") === "row" ? "rowheader" : "columnheader";
  return { BUTTON: "button", H1: "heading", H2: "heading", H3: "heading", H4: "heading", H5: "heading", H6: "heading", NAV: "navigation", MAIN: "main", ASIDE: "complementary", UL: "list", OL: "list", LI: "listitem",
    TABLE: "table", TR: "row", TD: "cell", TEXTAREA: "textbox", HR: "separator", FIGURE: "figure", FIGCAPTION: "caption", DETAILS: "group", SUMMARY: "summary", BLOCKQUOTE: "blockquote", INS: "insertion", DEL: "deletion", SUP: "superscript", CODE: "code", DIALOG: "dialog", VIDEO: "video", S: "deletion (s)", TIME: "time" }[t] || "";
}
const gone = (el) => el.hidden || el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true" || el.classList?.contains("hidden");
const words = (el) => { let s = ""; for (const c of el.childNodes) { if (c.nodeType === 3) s += c.data; else if (c.nodeType === 1 && !gone(c)) s += nameOf(c, true); } return s; };
export function nameOf(el, inner = false) {
  const by = el.getAttribute("aria-labelledby"); if (by) return by.split(/\s+/).map((i) => el.ownerDocument.getElementById(i)?.textContent || "").join(" ");
  const l = el.getAttribute("aria-label"); if (l) return l;
  if (el.tagName === "IMG") return el.getAttribute("alt") ?? "(no alt: the file name is read)";
  if (inner || NAMED_BY_WORDS.has(roleOf(el))) { const w = words(el); if (w.trim() || inner) return w; }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { const lab = el.closest("label"); if (lab) return words(lab).trim(); return el.getAttribute("placeholder") || el.getAttribute("title") || ""; }
  return el.getAttribute("title") || "";
}
const clean = (s) => String(s).replace(/\s+/g, " ").trim();
export function tree(el, { depth = 0, out = [] } = {}) {
  if (el.nodeType === 3) { const t = clean(el.data); if (t) out.push("  ".repeat(depth) + `"${t}"`); return out; }
  if (el.nodeType !== 1 || gone(el)) return out;
  const role = roleOf(el), st = [];
  for (const a of ["aria-level", "aria-expanded", "aria-selected", "aria-checked", "aria-pressed", "aria-current", "aria-haspopup", "aria-live", "aria-activedescendant", "aria-controls", "aria-multiline", "aria-describedby", "aria-description", "aria-invalid"]) if (el.hasAttribute(a)) st.push(`${a.slice(5)}=${el.getAttribute(a)}`);
  if (/^H[1-6]$/.test(el.tagName) && !el.getAttribute("aria-level")) st.push("level=" + el.tagName[1]);
  if (el.tagName === "INPUT" && el.hasAttribute("checked")) st.push("checked");
  if (el.hasAttribute("disabled")) st.push("disabled");
  if (el.hasAttribute("open")) st.push("open");
  const ti = el.getAttribute("tabindex"), stop = ti != null ? Number(ti) >= 0 : /^(BUTTON|INPUT|TEXTAREA|SELECT|SUMMARY)$/.test(el.tagName) || (el.tagName === "A" && el.hasAttribute("href")) || el.getAttribute("contenteditable") === "true" || el.contentEditable === "true";
  if (stop && !el.hasAttribute("disabled")) st.push("TAB"); else if (ti === "-1") st.push("tab=-1");
  const label = el.getAttribute("aria-label");
  if (!role && !label) { for (const c of el.childNodes) tree(c, { depth, out }); return out; }
  const named = NAMED_BY_WORDS.has(role) || label || FLAT.has(role) || /textbox|searchbox|spinbutton/.test(role), name = named ? clean(nameOf(el)) : "";
  out.push("  ".repeat(depth) + (role || "(no role)") + (named ? ` '${name}'` : "") + (st.length ? ` [${st.join(", ")}]` : ""));
  if (FLAT.has(role)) return out;
  if (NAMED_BY_WORDS.has(role) && !el.children.length) return out;
  for (const c of el.childNodes) tree(c, { depth: depth + 1, out });
  return out;
}
// The stops of the Tab key, in order.
export function stops(el, out = []) { for (const l of tree(el)) if (/\bTAB\b/.test(l)) out.push(l.trim()); return out; }
