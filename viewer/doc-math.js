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
// Also \overset \underset \stackrel, \overbrace and \underbrace with their words, \xrightarrow, \boxed, \not, \pmod,
// \substack, and equation, gather, align, split, smallmatrix, array.
// What can't be drawn as it is built (a { without its }, a part missing) is shown as the LaTeX it is, in red, and said in
// problems(); a command it doesn't know is shown as typed, with its {…}, among the rest drawn. Never an empty spot.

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
  // more of what school and university papers use
  leqslant: "⩽", geqslant: "⩾", nleq: "≰", ngeq: "≱", subsetneq: "⊊", supsetneq: "⊋", nsubseteq: "⊈", sqsubseteq: "⊑",
  triangleq: "≜", coloneqq: "≔", doteq: "≐", asymp: "≍", lesssim: "≲", gtrsim: "≳", prec: "≺", succ: "≻", preceq: "⪯", succeq: "⪰",
  longrightarrow: "⟶", longleftarrow: "⟵", Longrightarrow: "⟹", Longleftarrow: "⟸", longleftrightarrow: "⟷", Longleftrightarrow: "⟺",
  uparrow: "↑", downarrow: "↓", updownarrow: "↕", Uparrow: "⇑", Downarrow: "⇓", nearrow: "↗", searrow: "↘", swarrow: "↙", nwarrow: "↖",
  hookrightarrow: "↪", rightleftharpoons: "⇌", leadsto: "⇝", gets: "←", longmapsto: "⟼",
  nmid: "∤", nparallel: "∦", notni: "∌", smallsetminus: "∖", backslash: "∖", odot: "⊙", ominus: "⊖", oslash: "⊘", bigcirc: "◯",
  top: "⊤", bot: "⊥", vdash: "⊢", dashv: "⊣", models: "⊨", intercal: "⊺", dagger: "†", ddagger: "‡", wp: "℘", mho: "℧", Finv: "Ⅎ",
  triangle: "△", square: "□", Box: "□", blacksquare: "■", diamond: "⋄", lozenge: "◊", checkmark: "✓", measuredangle: "∡", sphericalangle: "∢",
  sharp: "♯", flat: "♭", natural: "♮", clubsuit: "♣", heartsuit: "♡", spadesuit: "♠", diamondsuit: "♢", S: "§", P: "¶", copyright: "©",
  pounds: "£", euro: "€", cdotp: "⋅", ldotp: ".", centerdot: "⋅", amalg: "⨿", uplus: "⊎", sqcup: "⊔", sqcap: "⊓", wr: "≀",
  imath: "ı", jmath: "ȷ", eth: "ð", complement: "∁", nexists: "∄", varkappa: "ϰ", digamma: "ϝ", lbrace: "{", rbrace: "}", lbrack: "[", rbrack: "]",
  surd: "√", bowtie: "⋈", Join: "⨝", ltimes: "⋉", rtimes: "⋊", mid: "∣", divides: "∣",
};
const BIG = { sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂", bigoplus: "⨁", bigotimes: "⨂", bigodot: "⨀", bigvee: "⋁", bigwedge: "⋀", bigsqcup: "⨆", biguplus: "⨄" };
const FUNCS = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg",
  "exp", "det", "dim", "ker", "deg", "gcd", "arg", "max", "min", "sup", "inf", "lim", "limsup", "liminf", "Pr", "hom", "lcm", "sgn", "arccot", "coth", "csch", "sech", "argmax", "argmin", "tr", "rank", "mod"];
const LIMITS = new Set(["lim", "max", "min", "sup", "inf", "limsup", "liminf", "det", "gcd", "Pr", "argmax", "argmin"]);
const ACCENTS = { hat: "^", widehat: "^", bar: "‾", overline: "‾", vec: "→", overrightarrow: "→", overleftarrow: "←", dot: "˙", ddot: "¨", dddot: "⃛", tilde: "~", widetilde: "~", check: "ˇ", breve: "˘", acute: "´", grave: "`", mathring: "˚", underline: "_" };
const SPACES = { ",": 0.17, ":": 0.22, ";": 0.28, " ": 0.25, quad: 1, qquad: 2, "!": -0.17, enspace: 0.5 };
const FENCES = { "(": "(", ")": ")", "[": "[", "]": "]", "\\{": "{", "\\}": "}", "|": "|", "\\|": "‖", "\\langle": "⟨", "\\rangle": "⟩", "\\lvert": "|", "\\rvert": "|", "\\lVert": "‖", "\\rVert": "‖", "\\lceil": "⌈", "\\rceil": "⌉", "\\lfloor": "⌊", "\\rfloor": "⌋", ".": "" };
const ENVS = { matrix: ["", ""], pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: ["{", "}"], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"], smallmatrix: ["", ""], cases: ["{", ""], dcases: ["{", ""], rcases: ["", "}"], aligned: ["", ""], align: ["", ""], "align*": ["", ""], alignat: ["", ""], "alignat*": ["", ""], split: ["", ""], gathered: ["", ""], gather: ["", ""], "gather*": ["", ""], equation: ["", ""], "equation*": ["", ""], multline: ["", ""], "multline*": ["", ""], array: ["", ""], subarray: ["", ""] };
const MAX_LEN = 20000;

// ---------- reading

// Nodes: {t: "row", k} {t: "i"|"n"|"o"|"text", v, big?} {t: "frac", a, b, line?} {t: "sqrt", a, n?} {t: "scr", a, sub?, sup?}
// {t: "acc", a, c, under?} {t: "fence", open, close, a} {t: "table", rows: [[row]], open, close, align?} {t: "space", em}
// {t: "font", v, a} {t: "bad", v}
function read(tex) {
  const s = String(tex || "").slice(0, MAX_LEN);
  let i = 0;
  const bad = [];
  let shape = false;            // something in the way it is built is wrong (not only a word it doesn't know)
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const cmd = () => { const m = /^\\([A-Za-z]+\*?|.)/.exec(s.slice(i)); i += m ? m[0].length : 1; return m ? m[1] : ""; };
  // One argument: {…}, or a single token.
  function arg() {
    ws();
    if (s[i] === "{") { i++; const r = row("}"); if (s[i] === "}") i++; else { bad.push("a { without its }"); shape = true; } return r; }
    // (one token alone: x_i^2 is x with i below and 2 above, not x with i² below; \frac12 is one half)
    if (/[0-9]/.test(s[i])) { i++; return { t: "n", v: s[i - 1] }; }
    const a = baseOf();
    return a || { t: "row", k: [], missing: true };
  }
  function optArg() { ws(); if (s[i] !== "[") return null; i++; const r = row("]"); if (s[i] === "]") i++; return r; }
  // A {…} as typed, its own braces inside it kept.
  function rawGroup() {
    if (s[i] !== "{") return "";
    let d = 0, j = i;
    for (; j < s.length; j++) { if (s[j] === "\\") { j++; continue; } if (s[j] === "{") d++; else if (s[j] === "}" && --d === 0) break; }
    if (j >= s.length) { bad.push("a { without its }"); shape = true; const v = s.slice(i); i = s.length; return v; }
    const v = s.slice(i, j + 1); i = j + 1; return v;
  }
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
    if (name === "array" || name === "subarray" || name === "alignat" || name === "alignat*") rawArg();
    const rows = [[]];
    let cell = [];
    const endCell = () => { rows[rows.length - 1].push({ t: "row", k: cell }); cell = []; };
    for (;;) {
      ws();
      if (i >= s.length) { bad.push(`\\begin{${name}} without \\end`); shape = true; break; }
      if (s.startsWith("\\end", i)) { i += 4; rawArg(); break; }
      if (s[i] === "&") { i++; endCell(); continue; }
      if (s.startsWith("\\hline", i) || s.startsWith("\\hdashline", i)) { i += s.startsWith("\\hline", i) ? 6 : 10; continue; }
      if (s.startsWith("\\\\", i)) { i += 2; endCell(); rows.push([]); continue; }
      const at = i, a = atom(true);
      if (a) cell.push(a);
      else if (i === at) { bad.push(`“${s[i]}”`); shape = true; i++; }      // (a } too many: without this step it would stand here for good)
    }
    endCell();
    if (rows.length > 1 && rows[rows.length - 1].every((c) => !c.k.length)) rows.pop();
    return { t: "table", rows, open, close, align: /align|split/.test(name) ? "rl" : /cases/.test(name) ? "ll" : "c" };
  }
  // Parts in each other: past some hundreds it is no formula any more, and shows as typed.
  let deep = 0;
  function inside(f) {
    if (deep >= 300) { bad.push("too many parts in each other"); shape = true; i = s.length; return null; }
    deep++;
    try { return f(); } finally { deep--; }
  }
  // One thing alone: a group, a number, a letter, a command or an operator.
  const baseOf = () => inside(alone), row = (end) => inside(() => rowOf(end)) || { t: "row", k: [] };
  function alone() {
    ws();
    const c = s[i];
    if (c == null || c === "}" || c === "&" || c === "^" || c === "_") return null;
    if (c === "{") { i++; const r = row("}"); if (s[i] === "}") i++; else { bad.push("a { without its }"); shape = true; } return r; }
    const no = /[0-9.]/.test(c) && /^[0-9]*\.?[0-9]+/.exec(s.slice(i, i + 400));      // (a full stop or … alone is no number)
    if (no) { i += no[0].length; return { t: "n", v: no[0] }; }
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
    // A brace's words go over or under it.
    if (base.t === "over" && base.brace && (base.brace === "⏞" ? sup && !sub : sub && !sup)) return { ...base, label: base.brace === "⏞" ? sup : sub };
    return sub || sup ? { t: "scr", a: base, ...(sub ? { sub } : {}), ...(sup ? { sup } : {}) } : base;
  }
  // A command's parts: each read as arg(); one that isn't there is said.
  const parts = (name, n) => { const out = []; for (let k = 0; k < n; k++) out.push(arg()); if (out.some((a) => a.missing)) { bad.push(`\\${name} with ${n === 1 ? "nothing after it" : "a part missing"}`); shape = true; } return out; };
  function command() {
    const name = cmd();
    if (name in SPACES) return { t: "space", em: SPACES[name] };
    if (name === "\\") return { t: "space", em: 0 };
    if (name in GREEK) return { t: "i", v: GREEK[name], greek: /^[A-Z]/.test(name) };
    if (name in BIG) return { t: "o", v: BIG[name], big: true, limits: !/int$/.test(name) };
    if (name in OPS) return { t: "o", v: OPS[name] };
    if (FUNCS.includes(name)) return { t: "i", v: name, fn: true, limits: LIMITS.has(name) };
    if (name === "operatorname" || name === "operatorname*") return { t: "i", v: rawArg(), fn: true, limits: name.endsWith("*") };
    if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") { const [a, b] = parts(name, 2); return { t: "frac", a, b }; }
    if (name === "binom" || name === "tbinom" || name === "dbinom") { const [a, b] = parts(name, 2); return { t: "fence", open: "(", close: ")", a: { t: "frac", a, b, line: false } }; }
    if (name === "sqrt") { const n = optArg(); const [a] = parts(name, 1); return { t: "sqrt", a, ...(n ? { n } : {}) }; }
    if (name in ACCENTS) { const [a] = parts(name, 1); return { t: "acc", c: ACCENTS[name], a, ...(name === "underline" ? { under: true } : {}) }; }
    // Words over or under: \overset{above}{base}, \underset, \stackrel; braces over and under; arrows with words on them.
    if (name === "overset" || name === "stackrel" || name === "underset") { const [o, a] = parts(name, 2); return { t: "over", a, [name === "underset" ? "under" : "over"]: o }; }
    if (name === "overbrace" || name === "underbrace") { const [a] = parts(name, 1); return { t: "over", a, brace: name === "overbrace" ? "⏞" : "⏟" }; }
    if (name === "xrightarrow" || name === "xleftarrow") { const u = optArg(); const [o] = parts(name, 1); return { t: "over", a: { t: "o", v: name === "xrightarrow" ? "⟶" : "⟵" }, over: o, ...(u ? { under: u } : {}) }; }
    if (name === "boxed" || name === "fbox") { const [a] = parts(name, 1); return { t: "box", a }; }
    if (name === "phantom" || name === "hphantom" || name === "vphantom") { parts(name, 1); return { t: "space", em: 0.5 }; }
    if (name === "color" || name === "textcolor") { rawArg(); if (name === "textcolor") { const [a] = parts(name, 1); return a; } return { t: "row", k: [] }; }
    if (name === "pmod") { const [a] = parts(name, 1); return { t: "row", k: [{ t: "space", em: 0.5 }, { t: "fence", open: "(", close: ")", a: { t: "row", k: [{ t: "i", v: "mod", fn: true }, a] } }] }; }
    if (name === "bmod") return { t: "i", v: "mod", fn: true };
    if (name === "not") { const a = atom(); return a?.t === "o" && a.v.length === 1 ? { t: "o", v: a.v + "\u0338" } : { t: "row", k: [{ t: "o", v: "/" }, ...(a ? [a] : [])] }; }
    if (name === "substack") { ws(); if (s[i] !== "{") return { t: "row", k: [] }; i++; const rows = [[]]; let cell = []; for (;;) { ws(); if (i >= s.length) { bad.push("a { without its }"); shape = true; break; } if (s[i] === "}") { i++; break; } if (s.startsWith("\\\\", i)) { i += 2; rows[rows.length - 1].push({ t: "row", k: cell }); cell = []; rows.push([]); continue; } const a = atom(true); if (a) cell.push(a); else i++; } rows[rows.length - 1].push({ t: "row", k: cell }); return { t: "table", rows, open: "", close: "", align: "c" }; }
    if (name === "text" || name === "textrm" || name === "mbox" || name === "textit" || name === "textbf") return { t: "text", v: rawArg() };
    if (name === "mathrm" || name === "mathbf" || name === "mathit" || name === "mathsf" || name === "mathtt" || name === "mathcal" || name === "mathbb" || name === "boldsymbol" || name === "mathfrak" || name === "mathscr")
      return { t: "font", v: name, a: arg() };
    if (name === "left") { const open = fence() ?? ""; const a = row("\\right"); let close = ""; if (s.startsWith("\\right", i)) { i += 6; close = fence() ?? ""; } else { bad.push("\\left without \\right"); shape = true; } return { t: "fence", open, close, a }; }
    if (name === "right") { bad.push("\\right without \\left"); shape = true; fence(); return null; }
    if (/^(big|Big|bigg|Bigg)[lr]?$/.test(name)) { const f = fence(); return f != null ? { t: "o", v: f } : null; }
    if (name === "begin") { const e = rawArg(); if (e in ENVS) return env(e); bad.push(`\\begin{${e}}`); return { t: "bad", v: `\\begin{${e}}` }; }
    if (name === "displaystyle" || name === "textstyle" || name === "scriptstyle" || name === "limits" || name === "nolimits" || name === "nonumber" || name === "notag" || name === "hline") return { t: "row", k: [] };
    if (name === "label" || name === "tag") { rawArg(); return { t: "row", k: [] }; }
    // One it doesn't know: shown as typed, with its {…} after it, so nothing of it is lost.
    bad.push("\\" + name);
    let v = "\\" + name;
    for (ws(); s[i] === "{" || s[i] === "["; ws()) { if (s[i] === "[") { const j = s.indexOf("]", i); if (j < 0) break; v += s.slice(i, j + 1); i = j + 1; } else v += rawGroup(); }
    return { t: "bad", v };
  }
  function rowOf(end) {
    const k = [];
    for (;;) {
      ws();
      if (i >= s.length) break;
      if (end === "}" && s[i] === "}") break;
      if (end === "]" && s[i] === "]") break;
      if (end === "\\right" && s.startsWith("\\right", i)) break;
      if (!end && s[i] === "}") { bad.push("a } without its {"); shape = true; i++; continue; }
      const at = i, a = atom(end === "&");
      if (a) k.push(a);
      else if (i === at) { if (!end) { bad.push(`“${s[i]}”`); shape = true; } i++; }
    }
    return { t: "row", k };
  }
  const tree = row(null);
  return { tree, bad: [...new Set(bad)], shape };
}

export const problems = (tex) => read(tex).bad;

// ---------- MathML

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VARIANT = { mathrm: "normal", mathbf: "bold", boldsymbol: "bold-italic", mathit: "italic", mathsf: "sans-serif", mathtt: "monospace", mathcal: "script", mathscr: "script", mathbb: "double-struck", mathfrak: "fraktur" };

// Letters and digits in a math font as the Unicode letters of that font (ℝ, 𝐅, 𝒪): browsers draw mathvariant="normal"
// alone, so \mathbb{R} would be an R. [capital A, small a, digit 0 or null, {letter: its own place}]
const ALPHA = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce, {}], italic: [0x1d434, 0x1d44e, null, { h: 0x210e }], "bold-italic": [0x1d468, 0x1d482, null, {}],
  script: [0x1d49c, 0x1d4b6, null, { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 }],
  fraktur: [0x1d504, 0x1d51e, null, { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 }],
  "double-struck": [0x1d538, 0x1d552, 0x1d7d8, { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 }],
  "sans-serif": [0x1d5a0, 0x1d5ba, 0x1d7e2, {}], monospace: [0x1d670, 0x1d68a, 0x1d7f6, {}],
};
export function inFont(text, font) {
  const f = ALPHA[font];
  if (!f) return text;
  return [...String(text)].map((ch) => {
    if (f[3][ch]) return String.fromCodePoint(f[3][ch]);
    if (/[A-Z]/.test(ch)) return String.fromCodePoint(f[0] + ch.charCodeAt(0) - 65);
    if (/[a-z]/.test(ch)) return String.fromCodePoint(f[1] + ch.charCodeAt(0) - 97);
    if (/[0-9]/.test(ch) && f[2]) return String.fromCodePoint(f[2] + ch.charCodeAt(0) - 48);
    return ch;
  }).join("");
}
// Brackets as typed keep their size; \left and \right (fence) grow with what is between them.
const BRACKET = new Set(["(", ")", "[", "]", "{", "}", "|", "‖", "⟨", "⟩", "⌊", "⌋", "⌈", "⌉", "/"]);
const OPENING = new Set(["(", "[", "{", "|", "‖", "⟨", "⌊", "⌈"]);
const isFn = (x) => (x?.t === "i" && x.fn) || (x?.t === "scr" && x.a?.t === "i" && x.a.fn);
// a thin space between a function and what it works on (sin x), none before a bracket (sin(x)) or at the end
const fnSpace = (next) => next && !(next.t === "o" && OPENING.has(next.v)) && next.t !== "fence" && !(next.t === "table" && next.open) && !(next.t === "space");
const keepSpaces = (s) => esc(s).replace(/^ +| +$/g, (m) => "\u00a0".repeat(m.length));

function ml(n, font = null) {
  const v = (x) => (font ? ` mathvariant="${font}"` : x);
  const shown = (t) => (ALPHA[font] ? inFont(t, font) : t);
  switch (n.t) {
    case "row": return n.k.length === 1 ? ml(n.k[0], font) : `<mrow>${n.k.map((x, j) => ml(x, font) + (isFn(x) && fnSpace(n.k[j + 1]) ? '<mspace width="0.1667em"/>' : "")).join("")}</mrow>`;
    case "i": return n.fn ? `<mrow><mi>${esc(n.v)}</mi><mo>&#x2061;</mo></mrow>` : ALPHA[font] ? `<mi mathvariant="normal">${esc(shown(n.v))}</mi>` : `<mi${v(n.greek ? ' mathvariant="normal"' : "")}>${esc(n.v)}</mi>`;
    case "n": return ALPHA[font] ? `<mn>${esc(shown(n.v))}</mn>` : `<mn${v("")}>${esc(n.v)}</mn>`;
    case "o": return n.big ? `<mo largeop="true"${n.limits ? ' movablelimits="true"' : ""}>${esc(n.v)}</mo>` : `<mo${BRACKET.has(n.v) ? ' stretchy="false"' : ""}${n.v === "|" || n.v === "‖" ? ' lspace="0" rspace="0"' : ""}>${esc(n.v)}</mo>`;
    case "text": return `<mtext>${keepSpaces(n.v)}</mtext>`;
    case "space": return `<mspace width="${n.em}em"/>`;
    case "bad": return `<merror><mtext>${esc(n.v)}</mtext></merror>`;
    case "font": return ml(n.a, VARIANT[n.v] || null);
    case "over": {
      if (n.brace) { const tag = n.brace === "⏞" ? "mover" : "munder", inner = `<${tag}>${ml(n.a, font)}<mo stretchy="true">${n.brace}</mo></${tag}>`; return n.label ? `<${tag}>${inner}${ml(n.label, font)}</${tag}>` : inner; }
      if (n.over && n.under) return `<munderover>${ml(n.a, font)}${ml(n.under, font)}${ml(n.over, font)}</munderover>`;
      return n.over ? `<mover>${ml(n.a, font)}${ml(n.over, font)}</mover>` : `<munder>${ml(n.a, font)}${ml(n.under, font)}</munder>`;
    }
    // (a border: Chrome draws no menclose)
    case "box": return `<mrow style="border:1px solid currentColor;padding:2px 4px">${ml(n.a, font)}</mrow>`;
    case "frac": return `<mfrac${n.line === false ? ' linethickness="0"' : ""}>${ml(n.a, font)}${ml(n.b, font)}</mfrac>`;
    case "sqrt": return n.n ? `<mroot>${ml(n.a, font)}${ml(n.n, font)}</mroot>` : `<msqrt>${ml(n.a, font)}</msqrt>`;
    case "acc": return n.under ? `<mrow style="border-bottom:1px solid currentColor;padding-bottom:1px">${ml(n.a, font)}</mrow>` 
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
      // (one element, with the function sign: a script holds one element in each place)
      const one = (x) => (after ? `<mrow>${x}${after}</mrow>` : x);
      if (n.sub && n.sup) return one(`<${under ? "munderover" : "msubsup"}>${base}${ml(n.sub, font)}${ml(n.sup, font)}</${under ? "munderover" : "msubsup"}>`);
      if (n.sub) return one(`<${under ? "munder" : "msub"}>${base}${ml(n.sub, font)}</${under ? "munder" : "msub"}>`);
      return one(`<${under ? "mover" : "msup"}>${base}${ml(n.sup, font)}</${under ? "mover" : "msup"}>`);
    }
  }
  return "";
}

// What can't be drawn as it is built (a { without its }, a part missing) shows as the LaTeX it is, in red: never an
// empty spot, nothing of it lost. A word it doesn't know shows as typed, in red, among the rest drawn.
const asTyped = (tex) => String(tex || "").trim();
export function mathml(tex, { display = true } = {}) {
  const { tree, shape } = read(tex);
  let body = ml(tree);
  if (shape || (!body.replace(/<[^>]+>/g, "").trim() && asTyped(tex) && !/<m(space|frac|sqrt|root|table)/.test(body))) body = `<merror><mtext>${esc(asTyped(tex))}</mtext></merror>`;
  return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ""}><semantics>${body}<annotation encoding="application/x-tex">${esc(tex)}</annotation></semantics></math>`;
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
    case "over":
      if (n.brace && n.label) { const top = n.brace === "⏞"; return `<m:${top ? "limUpp" : "limLow"}><m:e>${om({ ...n, label: null }, font)}</m:e><m:lim>${om(n.label, font)}</m:lim></m:${top ? "limUpp" : "limLow"}>`; }
      if (n.brace) return `<m:groupChr><m:groupChrPr><m:chr m:val="${n.brace}"/><m:pos m:val="${n.brace === "⏞" ? "top" : "bot"}"/><m:vertJc m:val="${n.brace === "⏞" ? "bot" : "top"}"/></m:groupChrPr>${e(n.a, font)}</m:groupChr>`;
      return (n.over ? `<m:limUpp><m:e>${n.under ? `<m:limLow>${e(n.a, font)}<m:lim>${om(n.under, font)}</m:lim></m:limLow>` : om(n.a, font)}</m:e><m:lim>${om(n.over, font)}</m:lim></m:limUpp>` : `<m:limLow>${e(n.a, font)}<m:lim>${om(n.under, font)}</m:lim></m:limLow>`);
    case "box": return `<m:borderBox>${e(n.a, font)}</m:borderBox>`;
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
  const { tree, shape } = read(tex);
  if (shape) return `<m:oMath>${run(asTyped(tex), { plain: true })}</m:oMath>`;
  return `<m:oMath>${omNested(nest(tree))}</m:oMath>`;
}
