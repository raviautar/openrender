// OpenRender docs: equations. The LaTeX a person or an agent writes between $$ lines, as MathML for the page and the
// PDF (browsers draw MathML themselves: no fonts or library to load) and as an equation Word can edit (OMML). Runs in
// Node and in the browser; no DOM, no dependencies. The page loads it only when a doc has an equation.
//
//   mathml(tex, {display})   <math> with its LaTeX kept in an annotation
//   omml(tex)                <m:oMath> for a docx paragraph
//   problems(tex)            what isn't understood: ["\\foo", "a { without its }"]
//
// What it reads: letters, numbers and operators; ^ and _ with or without braces; \frac \dfrac \tfrac \binom; \sqrt and
// \sqrt[n]; Greek letters; \sum \prod \int \oint \lim with their limits; \sin \cos \log \ln \exp \max \min and the like;
// \text \mathrm \mathbf \mathit \operatorname; \hat \bar \vec \dot \ddot \tilde \overline \underline; \left( \right) and
// the other fences; \, \; \quad \qquad; matrix, pmatrix, bmatrix, vmatrix, cases and aligned with & and \\.

const GREEK = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ", varrho: "ϱ", sigma: "σ",
  varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const OPS = {
  cdot: "⋅", times: "×", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆", circ: "∘", bullet: "∙",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝",
  ll: "≪", gg: "≫", lt: "<", gt: ">", to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐",
  Leftrightarrow: "⇔", implies: "⟹", iff: "⟺", mapsto: "↦", in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃",
  supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬", lnot: "¬",
  land: "∧", wedge: "∧", lor: "∨", vee: "∨", infty: "∞", partial: "∂", nabla: "∇", prime: "′", degree: "°", angle: "∠",
  perp: "⊥", parallel: "∥", mid: "∣", ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", colon: ":", hbar: "ℏ", ell: "ℓ",
  Re: "ℜ", Im: "ℑ", aleph: "ℵ", therefore: "∴", because: "∵", oplus: "⊕", otimes: "⊗", langle: "⟨", rangle: "⟩",
  lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋", vert: "|", Vert: "‖", "|": "‖", "{": "{", "}": "}", "%": "%", "$": "$", "#": "#",
  "&": "&", _: "_",
};
const BIG = { sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂" };
const FUNCS = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg",
  "exp", "det", "dim", "ker", "deg", "gcd", "arg", "max", "min", "sup", "inf", "lim", "limsup", "liminf", "Pr"];
const LIMITS = new Set(["lim", "max", "min", "sup", "inf", "limsup", "liminf", "det", "gcd", "Pr"]);
const ACCENTS = { hat: "^", widehat: "^", bar: "‾", overline: "‾", vec: "→", dot: "˙", ddot: "¨", tilde: "~", widetilde: "~", check: "ˇ", breve: "˘", underline: "_" };
const SPACES = { ",": 0.17, ":": 0.22, ";": 0.28, " ": 0.25, quad: 1, qquad: 2, "!": -0.17, enspace: 0.5 };
const FENCES = { "(": "(", ")": ")", "[": "[", "]": "]", "\\{": "{", "\\}": "}", "|": "|", "\\|": "‖", "\\langle": "⟨", "\\rangle": "⟩", "\\lvert": "|", "\\rvert": "|", "\\lVert": "‖", "\\rVert": "‖", "\\lceil": "⌈", "\\rceil": "⌉", "\\lfloor": "⌊", "\\rfloor": "⌋", ".": "" };
const ENVS = { matrix: ["", ""], pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: ["{", "}"], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"], cases: ["{", ""], aligned: ["", ""], align: ["", ""], "align*": ["", ""], gathered: ["", ""], array: ["", ""] };
const MAX_LEN = 20000;

// ---------- reading

// Nodes: {t: "row", k} {t: "i"|"n"|"o"|"text", v, big?} {t: "frac", a, b, line?} {t: "sqrt", a, n?} {t: "scr", a, sub?, sup?}
// {t: "acc", a, c, under?} {t: "fence", open, close, a} {t: "table", rows: [[row]], open, close, align?} {t: "space", em}
// {t: "font", v, a} {t: "bad", v}
function read(tex) {
  const s = String(tex || "").slice(0, MAX_LEN);
  let i = 0;
  const bad = [];
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const cmd = () => { const m = /^\\([A-Za-z]+\*?|.)/.exec(s.slice(i)); i += m ? m[0].length : 1; return m ? m[1] : ""; };
  // One argument: {…}, or a single token.
  function arg() {
    ws();
    if (s[i] === "{") { i++; const r = row("}"); if (s[i] === "}") i++; else bad.push("a { without its }"); return r; }
    // (one token alone: x_i^2 is x with i below and 2 above, not x with i² below; \frac12 is one half)
    if (/[0-9]/.test(s[i])) { i++; return { t: "n", v: s[i - 1] }; }
    const a = baseOf();
    return a || { t: "row", k: [] };
  }
  function optArg() { ws(); if (s[i] !== "[") return null; i++; const r = row("]"); if (s[i] === "]") i++; return r; }
  function rawArg() { ws(); if (s[i] !== "{") return ""; const j = s.indexOf("}", i); if (j < 0) { bad.push("a { without its }"); const v = s.slice(i + 1); i = s.length; return v; } const v = s.slice(i + 1, j); i = j + 1; return v; }
  function fence() {
    ws();
    if (s[i] === "\\") { const at = i, c = "\\" + cmd(); if (c in FENCES) return FENCES[c]; i = at; return null; }
    const c = s[i];
    if (c && c in FENCES) { i++; return FENCES[c]; }
    return null;
  }
  function env(name) {
    const [open, close] = ENVS[name];
    if (name === "array") rawArg();
    const rows = [[]];
    let cell = [];
    const endCell = () => { rows[rows.length - 1].push({ t: "row", k: cell }); cell = []; };
    for (;;) {
      ws();
      if (i >= s.length) { bad.push(`\\begin{${name}} without \\end`); break; }
      if (s.startsWith("\\end", i)) { i += 4; rawArg(); break; }
      if (s[i] === "&") { i++; endCell(); continue; }
      if (s.startsWith("\\\\", i)) { i += 2; endCell(); rows.push([]); continue; }
      const a = atom(true);
      if (a) cell.push(a);
    }
    endCell();
    if (rows.length > 1 && rows[rows.length - 1].every((c) => !c.k.length)) rows.pop();
    return { t: "table", rows, open, close, align: /align|aligned/.test(name) ? "rl" : name === "cases" ? "ll" : "c" };
  }
  // One thing alone: a group, a number, a letter, a command or an operator.
  function baseOf() {
    ws();
    const c = s[i];
    if (c == null || c === "}" || c === "&" || c === "^" || c === "_") return null;
    if (c === "{") { i++; const r = row("}"); if (s[i] === "}") i++; else bad.push("a { without its }"); return r; }
    if (/[0-9.]/.test(c)) { const m = /^[0-9]*\.?[0-9]+|^[0-9]+/.exec(s.slice(i)); i += m[0].length; return { t: "n", v: m[0] }; }
    if (/[A-Za-z]/.test(c)) { i++; return { t: "i", v: c }; }
    if (c === "\\") return command();
    if (c === "'") { i++; return { t: "o", v: "′" }; }
    if (c === "~") { i++; return { t: "space", em: 0.25 }; }
    i++;
    return { t: "o", v: c === "-" ? "−" : c === "*" ? "∗" : c };
  }
  // One thing, with what is above and below it.
  function atom(inEnv = false) {
    ws();
    if (i >= s.length) return null;
    const c = s[i];
    if (c === "}" || c === "]" && !inEnv) return null;
    if (inEnv && (c === "&" || s.startsWith("\\\\", i) || s.startsWith("\\end", i))) return null;
    const base = c === "^" || c === "_" ? { t: "row", k: [] } : baseOf();
    if (!base) return null;
    // ^ and _, in either order, and primes.
    let sub = null, sup = null;
    for (;;) {
      ws();
      if (s[i] === "_" && !sub) { i++; sub = arg(); continue; }
      if (s[i] === "^" && !sup) { i++; sup = arg(); continue; }
      if (s[i] === "'" && !sup) { let n = 0; while (s[i] === "'") { i++; n++; } sup = { t: "o", v: "′".repeat(n) }; continue; }
      break;
    }
    return sub || sup ? { t: "scr", a: base, ...(sub ? { sub } : {}), ...(sup ? { sup } : {}) } : base;
  }
  function command() {
    const name = cmd();
    if (name in SPACES) return { t: "space", em: SPACES[name] };
    if (name === "\\") return { t: "space", em: 0 };
    if (name in GREEK) return { t: "i", v: GREEK[name], greek: /^[A-Z]/.test(name) };
    if (name in BIG) return { t: "o", v: BIG[name], big: true, limits: !/int$/.test(name) };
    if (name in OPS) return { t: "o", v: OPS[name] };
    if (FUNCS.includes(name)) return { t: "i", v: name, fn: true, limits: LIMITS.has(name) };
    if (name === "operatorname" || name === "operatorname*") return { t: "i", v: rawArg(), fn: true, limits: name.endsWith("*") };
    if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") return { t: "frac", a: arg(), b: arg() };
    if (name === "binom" || name === "tbinom" || name === "dbinom") return { t: "fence", open: "(", close: ")", a: { t: "frac", a: arg(), b: arg(), line: false } };
    if (name === "sqrt") { const n = optArg(); return { t: "sqrt", a: arg(), ...(n ? { n } : {}) }; }
    if (name in ACCENTS) return { t: "acc", c: ACCENTS[name], a: arg(), ...(name === "underline" ? { under: true } : {}) };
    if (name === "text" || name === "textrm" || name === "mbox" || name === "textit" || name === "textbf") return { t: "text", v: rawArg() };
    if (name === "mathrm" || name === "mathbf" || name === "mathit" || name === "mathsf" || name === "mathtt" || name === "mathcal" || name === "mathbb" || name === "boldsymbol")
      return { t: "font", v: name, a: arg() };
    if (name === "left") { const open = fence() ?? ""; const a = row("\\right"); let close = ""; if (s.startsWith("\\right", i)) { i += 6; close = fence() ?? ""; } else bad.push("\\left without \\right"); return { t: "fence", open, close, a }; }
    if (name === "right") { bad.push("\\right without \\left"); fence(); return null; }
    if (/^(big|Big|bigg|Bigg)[lr]?$/.test(name)) { const f = fence(); return f != null ? { t: "o", v: f } : null; }
    if (name === "begin") { const e = rawArg(); if (e in ENVS) return env(e); bad.push(`\\begin{${e}}`); return { t: "bad", v: `\\begin{${e}}` }; }
    if (name === "displaystyle" || name === "textstyle" || name === "limits" || name === "nolimits") return { t: "row", k: [] };
    if (name === "label" || name === "tag") { rawArg(); return { t: "row", k: [] }; }
    bad.push("\\" + name);
    return { t: "bad", v: "\\" + name };
  }
  function row(end) {
    const k = [];
    for (;;) {
      ws();
      if (i >= s.length) break;
      if (end === "}" && s[i] === "}") break;
      if (end === "]" && s[i] === "]") break;
      if (end === "\\right" && s.startsWith("\\right", i)) break;
      if (!end && s[i] === "}") { bad.push("a } without its {"); i++; continue; }
      const at = i, a = atom(end === "&");
      if (a) k.push(a);
      else if (i === at) { if (!end) { bad.push(`“${s[i]}”`); } i++; }
    }
    return { t: "row", k };
  }
  const tree = row(null);
  return { tree, bad: [...new Set(bad)] };
}

export const problems = (tex) => read(tex).bad;

// ---------- MathML

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VARIANT = { mathrm: "normal", mathbf: "bold", boldsymbol: "bold-italic", mathit: "italic", mathsf: "sans-serif", mathtt: "monospace", mathcal: "script", mathbb: "double-struck" };

function ml(n, font = null) {
  const v = (x) => (font ? ` mathvariant="${font}"` : x);
  switch (n.t) {
    case "row": return n.k.length === 1 ? ml(n.k[0], font) : `<mrow>${n.k.map((x) => ml(x, font)).join("")}</mrow>`;
    case "i": return n.fn ? `<mi>${esc(n.v)}</mi><mo>&#x2061;</mo>` : `<mi${v(n.greek ? ' mathvariant="normal"' : "")}>${esc(n.v)}</mi>`;
    case "n": return `<mn${v("")}>${esc(n.v)}</mn>`;
    case "o": return n.big ? `<mo largeop="true"${n.limits ? ' movablelimits="true"' : ""}>${esc(n.v)}</mo>` : `<mo>${esc(n.v)}</mo>`;
    case "text": return `<mtext>${esc(n.v)}</mtext>`;
    case "space": return `<mspace width="${n.em}em"/>`;
    case "bad": return `<merror><mtext>${esc(n.v)}</mtext></merror>`;
    case "font": return ml(n.a, VARIANT[n.v] || null);
    case "frac": return `<mfrac${n.line === false ? ' linethickness="0"' : ""}>${ml(n.a, font)}${ml(n.b, font)}</mfrac>`;
    case "sqrt": return n.n ? `<mroot>${ml(n.a, font)}${ml(n.n, font)}</mroot>` : `<msqrt>${ml(n.a, font)}</msqrt>`;
    case "acc": return n.under ? `<munder accentunder="true">${ml(n.a, font)}<mo>${esc(n.c)}</mo></munder>` 
      // (as an accent Chrome draws a bar not at all with the system's math font, and the others crowded: over it, they read)
      : `<mover>${ml(n.a, font)}<mo>${esc(n.c)}</mo></mover>`;
    case "fence": return `<mrow>${n.open ? `<mo fence="true">${esc(n.open)}</mo>` : ""}${ml(n.a, font)}${n.close ? `<mo fence="true">${esc(n.close)}</mo>` : ""}</mrow>`;
    case "table": {
      const al = (k) => (n.align === "rl" ? (k % 2 ? "left" : "right") : n.align === "ll" ? "left" : "center");
      const t = `<mtable${n.align === "rl" ? ' columnspacing="0"' : ""}>${n.rows.map((r) => `<mtr>${r.map((c, k) => `<mtd columnalign="${al(k)}">${ml(c, font)}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
      return n.open || n.close ? `<mrow>${n.open ? `<mo fence="true">${esc(n.open)}</mo>` : ""}${t}${n.close ? `<mo fence="true">${esc(n.close)}</mo>` : ""}</mrow>` : t;
    }
    case "scr": {
      const a = n.a, under = (a.t === "o" && a.big && a.limits) || (a.t === "i" && a.fn && a.limits);
      const base = a.t === "i" && a.fn ? `<mi>${esc(a.v)}</mi>` : ml(a, font), after = a.t === "i" && a.fn ? "<mo>&#x2061;</mo>" : "";
      if (n.sub && n.sup) return `<${under ? "munderover" : "msubsup"}>${base}${ml(n.sub, font)}${ml(n.sup, font)}</${under ? "munderover" : "msubsup"}>${after}`;
      if (n.sub) return `<${under ? "munder" : "msub"}>${base}${ml(n.sub, font)}</${under ? "munder" : "msub"}>${after}`;
      return `<${under ? "mover" : "msup"}>${base}${ml(n.sup, font)}</${under ? "mover" : "msup"}>${after}`;
    }
  }
  return "";
}

export function mathml(tex, { display = true } = {}) {
  const { tree } = read(tex);
  return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ""}><semantics>${ml(tree)}<annotation encoding="application/x-tex">${esc(tex)}</annotation></semantics></math>`;
}

// ---------- OMML (Word)

const x = (s) => esc(s).replace(/'/g, "&apos;");
const run = (t, { plain = false, font = null } = {}) => `<m:r>${plain || font ? `<m:rPr>${plain ? "<m:nor/>" : ""}${font === "bold" ? '<m:sty m:val="b"/>' : font === "normal" ? '<m:sty m:val="p"/>' : font === "bold-italic" ? '<m:sty m:val="bi"/>' : font === "double-struck" ? '<m:scr m:val="double-struck"/>' : font === "script" ? '<m:scr m:val="script"/>' : ""}</m:rPr>` : ""}<m:t xml:space="preserve">${x(t)}</m:t></m:r>`;
const e = (n, f) => `<m:e>${om(n, f)}</m:e>`;
// Word's mark for where the lines of an aligned block line up (the & in LaTeX).
const ALN = '<m:r><m:rPr><m:aln/></m:rPr><m:t></m:t></m:r>';

function om(n, font = null) {
  switch (n.t) {
    case "row": return n.k.map((k) => om(k, font)).join("");
    case "i": return n.fn ? `<m:func><m:fName>${run(n.v, { font: "normal" })}</m:fName><m:e></m:e></m:func>` : run(n.v, { font: n.greek ? "normal" : font });
    case "n": return run(n.v, { font: font === "bold" ? "bold" : null });
    case "o": return run(n.v);
    case "text": return run(n.v, { plain: true });
    case "space": return n.em > 0 ? run(n.em >= 1 ? "\u2003".repeat(Math.round(n.em)) : "\u2009") : "";
    case "bad": return run(n.v, { plain: true });
    case "font": return om(n.a, VARIANT[n.v] || null);
    case "frac": return `<m:f>${n.line === false ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ""}<m:num>${om(n.a, font)}</m:num><m:den>${om(n.b, font)}</m:den></m:f>`;
    case "sqrt": return `<m:rad>${n.n ? "" : '<m:radPr><m:degHide m:val="1"/></m:radPr>'}<m:deg>${n.n ? om(n.n, font) : ""}</m:deg>${e(n.a, font)}</m:rad>`;
    case "acc": return n.under ? `<m:groupChr><m:groupChrPr><m:chr m:val="_"/><m:pos m:val="bot"/></m:groupChrPr>${e(n.a, font)}</m:groupChr>`
      : n.c === "‾" ? `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${e(n.a, font)}</m:bar>`
      : `<m:acc><m:accPr><m:chr m:val="${x({ "^": "\u0302", "→": "\u20D7", "˙": "\u0307", "¨": "\u0308", "~": "\u0303", ˇ: "\u030C", "˘": "\u0306" }[n.c] || n.c)}"/></m:accPr>${e(n.a, font)}</m:acc>`;
    case "fence": return `<m:d><m:dPr><m:begChr m:val="${x(n.open)}"/><m:endChr m:val="${x(n.close)}"/></m:dPr>${e(n.a, font)}</m:d>`;
    case "table": {
      const body = n.align === "rl"
        // aligned: each row one line, its & as Word's alignment mark
        ? `<m:eqArr>${n.rows.map((r) => `<m:e>${r.map((c, k) => (k ? ALN : "") + om(c, font)).join("")}</m:e>`).join("")}</m:eqArr>`
        : `<m:m>${n.rows.map((r) => `<m:mr>${r.map((c) => e(c, font)).join("")}</m:mr>`).join("")}</m:m>`;
      return n.open || n.close ? `<m:d><m:dPr><m:begChr m:val="${x(n.open)}"/><m:endChr m:val="${x(n.close)}"/></m:dPr><m:e>${body}</m:e></m:d>` : body;
    }
    case "scr": {
      const a = n.a;
      if (a.t === "o" && a.big) {
        return `<m:nary><m:naryPr><m:chr m:val="${x(a.v)}"/><m:limLoc m:val="${a.limits ? "undOvr" : "subSup"}"/>${n.sub ? "" : '<m:subHide m:val="1"/>'}${n.sup ? "" : '<m:supHide m:val="1"/>'}</m:naryPr><m:sub>${n.sub ? om(n.sub, font) : ""}</m:sub><m:sup>${n.sup ? om(n.sup, font) : ""}</m:sup><m:e></m:e></m:nary>`;
      }
      if (a.t === "i" && a.fn && a.limits && n.sub && !n.sup) return `<m:func><m:fName><m:limLow><m:e>${run(a.v, { font: "normal" })}</m:e><m:lim>${om(n.sub, font)}</m:lim></m:limLow></m:fName><m:e></m:e></m:func>`;
      const base = e(a, font);
      if (n.sub && n.sup) return `<m:sSubSup>${base}<m:sub>${om(n.sub, font)}</m:sub><m:sup>${om(n.sup, font)}</m:sup></m:sSubSup>`;
      if (n.sub) return `<m:sSub>${base}<m:sub>${om(n.sub, font)}</m:sub></m:sSub>`;
      return `<m:sSup>${base}<m:sup>${om(n.sup, font)}</m:sup></m:sSup>`;
    }
  }
  return "";
}

// A big operator's body (∑ x_i) is what follows it in the row: Word wants it inside the n-ary. The same for a function's
// argument (sin x).
function nest(n) {
  if (n.t !== "row") return n;
  const k = n.k.map(nest), out = [];
  for (let j = 0; j < k.length; j++) {
    const c = k[j], big = (c.t === "scr" && c.a.t === "o" && c.a.big) || (c.t === "o" && c.big);
    const fn = (c.t === "i" && c.fn) || (c.t === "scr" && c.a.t === "i" && c.a.fn);
    if ((big || fn) && j + 1 < k.length) {
      // up to the next + − = (for a sum), or the next thing (for a function)
      let end = j + 1;
      if (big) while (end < k.length && !(k[end].t === "o" && /^[=<>≤≥≠≈+−]$/.test(k[end].v))) end++;
      else end = j + 2;
      out.push({ t: "body", head: c, a: { t: "row", k: k.slice(j + 1, end) } });
      j = end - 1;
    } else out.push(c);
  }
  return { t: "row", k: out };
}
function omNested(n, font) {
  if (n.t === "row") return n.k.map((k) => omNested(k, font)).join("");
  if (n.t !== "body") return om(n, font);
  const head = om(n.head, font), inner = omNested(n.a, font);
  // Into the n-ary's or the function's own <m:e>; one with a power (sin² x) keeps its argument after it.
  return /<m:e><\/m:e><\/(m:nary|m:func)>$/.test(head) ? head.replace(/<m:e><\/m:e><\/(m:nary|m:func)>$/, `<m:e>${inner}</m:e></$1>`) : head + inner;
}

export function omml(tex) {
  const { tree } = read(tex);
  return `<m:oMath>${omNested(nest(tree))}</m:oMath>`;
}
