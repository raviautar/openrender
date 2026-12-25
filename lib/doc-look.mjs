// How a doc's exports look: its design system's faces and colours (lib/ds.mjs docLook) and the faces picked in the doc's
// Style, as its page has them. exportLook({fonts, look, file}) -> {head, word}: head is what goes in the <head> of the
// HTML file and the printout, word what docx() takes. With neither, "" and null: the export as it is.
//   fonts: {headings, body}, each "serif", "sans", "mono" or a font's name; look: docLook(system) or null
//   file(url) -> a font file's address in what is exported (its data in a file that travels, the address itself on paper)

const SANS = '"Public Sans",system-ui,-apple-system,"Segoe UI",Arial,sans-serif', SERIF = '"Source Serif 4",Georgia,"Times New Roman",serif', MONO = "ui-monospace,Menlo,Consolas,monospace";
// Names a Word document can't ask for: they stand for whatever the reader's system has.
const GENERIC = /^(system-ui|-apple-system|blinkmacsystemfont|ui-[a-z-]+|sans-serif|serif|monospace|cursive|fantasy|inherit|var\(.*)$/i;
const ok = (x) => (typeof x === "string" && x && !/[{};<>\\]/.test(x) ? x : null);
const quoted = (n) => `"${String(n).replace(/["\\;{}<>]/g, "")}"`;
const firstNamed = (stack) => String(stack || "").split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).find((f) => f && !GENERIC.test(f)) || null;

export function exportLook({ fonts = null, look = null, file = (u) => u } = {}) {
  const f = { headings: "serif", body: "sans", ...(fonts || {}) };
  if (!look && f.headings === "serif" && f.body === "sans") return { head: "", word: null };
  const sans = ok(look?.sans) || SANS, serif = ok(look?.serif) || SERIF, l = look || {};
  const css = (v) => (v === "sans" ? sans : v === "serif" ? serif : v === "mono" ? MONO : `${quoted(v)},${sans}`);
  const word = (v) => (v === "sans" ? (look?.sans && firstNamed(look.sans)) || "Arial" : v === "serif" ? (look?.serif && firstNamed(look.serif)) || "Georgia" : v === "mono" ? "Consolas" : String(v));
  const rules = [
    `:root{--doc-sans:${sans};--doc-serif:${serif}}`,
    `body{font-family:${css(f.body)}${l.ink ? `;color:${l.ink}` : ""}}`,
    `h1,h2,h3,h4,h5,h6,.doc-title{font-family:${css(f.headings)}}`,
    l.head && `h1,h2,h3,h4,.doc-title{color:${l.head}}`,
    l.ink2 && `h5,h6,blockquote,.footnote,nav.toc a{color:${l.ink2}}`,
    l.link && `a{color:${l.link}}`,
    l.line && `th,td,hr{border-color:${l.line}}`,
    l.soft && `th{background:${l.soft}}`,
  ].filter(Boolean).join("\n");
  const faces = fontRules(l.fontFaces).replace(/url\(\s*["']?(\/a\/[^"')]+)["']?\s*\)/g, (m, u) => `url("${file(u)}")`);
  return {
    head: `${faces ? `<style>${faces}</style>` : ""}<style>${rules}</style>`,
    word: { body: word(f.body), head: word(f.headings), sans: word("sans"), serif: word("serif"), ...Object.fromEntries(["ink", "ink2", "head", "link", "line", "soft"].filter((k) => /^#[0-9a-f]{6}$/i.test(l[k] || "")).map((k) => [k === "head" ? "headInk" : k, l[k].slice(1).toUpperCase()])) },
  };
}
// Only font rules, and nothing that ends the <style> they stand in.
const fontRules = (s) => String(s || "").split("\n").filter((r) => !/</.test(r) && /^(@font-face\s*\{.*\}|@import\s+url\("https:\/\/fonts\.googleapis\.com\/[^"]*"\);?)$/.test(r.trim())).join("\n");
