// A Word equation (OMML, as lib/xml-read.mjs reads it: {n, a, c, t}) as LaTeX, for a doc's equation block
// (viewer/doc-math.js reads it back). Fractions, scripts, roots, sums and integrals, brackets, matrices, lines of
// equations, accents, bars, functions, limits, braces and boxes; what it doesn't know gives its words, in order.
import { kid, kids } from "./xml-read.mjs";

const NARY = { "∑": "\\sum", "∏": "\\prod", "∐": "\\coprod", "∫": "\\int", "∬": "\\iint", "∭": "\\iiint", "∮": "\\oint", "⋃": "\\bigcup", "⋂": "\\bigcap", "⋁": "\\bigvee", "⋀": "\\bigwedge", "⨁": "\\bigoplus", "⨂": "\\bigotimes" };
const ACC = { "\u0302": "\\hat", "^": "\\hat", "\u0305": "\\bar", "\u0304": "\\bar", "‾": "\\bar", "¯": "\\bar", "\u20d7": "\\vec", "→": "\\vec", "\u0307": "\\dot", "˙": "\\dot", "\u0308": "\\ddot", "¨": "\\ddot", "\u0303": "\\tilde", "~": "\\tilde", "\u030c": "\\check", "\u0306": "\\breve", "\u0301": "\\acute", "\u0300": "\\grave" };
const FENCE = { "(": "(", ")": ")", "[": "[", "]": "]", "{": "\\{", "}": "\\}", "|": "|", "‖": "\\|", "⟨": "\\langle", "⟩": "\\rangle", "〈": "\\langle", "〉": "\\rangle", "⌊": "\\lfloor", "⌋": "\\rfloor", "⌈": "\\lceil", "⌉": "\\rceil", "": "." };
const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "dim", "ker", "deg", "gcd", "arg", "Pr", "liminf", "limsup"]);
// Signs as LaTeX commands: what doc-math.js reads back the surest.
const SIGN = { "−": "-", "×": "\\times ", "÷": "\\div ", "±": "\\pm ", "∓": "\\mp ", "·": "\\cdot ", "⋅": "\\cdot ", "≤": "\\leq ", "≥": "\\geq ", "≠": "\\neq ", "≈": "\\approx ", "≡": "\\equiv ", "∼": "\\sim ", "∝": "\\propto ", "∞": "\\infty ", "∂": "\\partial ", "∇": "\\nabla ", "→": "\\to ", "←": "\\leftarrow ", "⇒": "\\Rightarrow ", "⇔": "\\Leftrightarrow ", "↦": "\\mapsto ", "∈": "\\in ", "∉": "\\notin ", "⊂": "\\subset ", "⊆": "\\subseteq ", "∪": "\\cup ", "∩": "\\cap ", "∅": "\\emptyset ", "∀": "\\forall ", "∃": "\\exists ", "¬": "\\neg ", "∧": "\\land ", "∨": "\\lor ", "…": "\\ldots ", "⋯": "\\cdots ", "°": "^\\circ ", "′": "'", "″": "''",
  α: "\\alpha ", β: "\\beta ", γ: "\\gamma ", δ: "\\delta ", ε: "\\varepsilon ", ϵ: "\\epsilon ", ζ: "\\zeta ", η: "\\eta ", θ: "\\theta ", ι: "\\iota ", κ: "\\kappa ", λ: "\\lambda ", μ: "\\mu ", ν: "\\nu ", ξ: "\\xi ", π: "\\pi ", ρ: "\\rho ", σ: "\\sigma ", τ: "\\tau ", υ: "\\upsilon ", φ: "\\varphi ", ϕ: "\\phi ", χ: "\\chi ", ψ: "\\psi ", ω: "\\omega ",
  Γ: "\\Gamma ", Δ: "\\Delta ", Θ: "\\Theta ", Λ: "\\Lambda ", Ξ: "\\Xi ", Π: "\\Pi ", Σ: "\\Sigma ", Φ: "\\Phi ", Ψ: "\\Psi ", Ω: "\\Omega ", "{": "\\{", "}": "\\}", "%": "\\%", "#": "\\#", $: "\\$", "\\": "\\backslash ", "\u2061": "", "\u200b": "" };

const val = (n) => n?.a?.["m:val"] ?? null;
const chrOf = (pr, dflt, name = "m:chr") => { const c = kid(pr, name); return c ? val(c) ?? "" : dflt; };
const hidden = (pr, name) => { const x = kid(pr, name); return !!x && !/^(0|off|false)$/i.test(val(x) || "on"); };

// One argument: a group unless it is a single letter or digit.
const g = (s) => `{${s}}`;
// A big operator typed as a plain sign (∑ with no limits) is its command too, as it was written.
const signs = (t, inArray) => [...t].map((ch) => (inArray && ch === "&" ? "&" : SIGN[ch] ?? (NARY[ch] ? NARY[ch] + " " : ch))).join("");

export function ommlToTex(node, { inArray = false } = {}) {
  const all = (n, o = {}) => (n?.c || []).map((k) => one(k, o)).join("");
  const part = (n, name, o) => all(kid(n, name), o);
  function one(n, o = {}) {
    switch (n.n) {
      case "m:oMathPara": return kids(n, "m:oMath").map((m) => all(m, o)).join(" \\\\ ");
      case "m:oMath": case "m:e": case "m:num": case "m:den": case "m:sub": case "m:sup": case "m:deg": case "m:lim": case "m:fName": return all(n, o);
      case "m:r": {
        const t = (n.c || []).filter((k) => k.n === "m:t" || k.n === "w:t").map((k) => k.t || "").join("");
        const pr = kid(n, "m:rPr");
        if (kid(pr, "m:nor") || (kid(pr, "m:sty") && val(kid(pr, "m:sty")) === "p" && t.length > 1 && /^[A-Za-z ]+$/.test(t) && !FUNCS.has(t.trim()))) return `\\text{${t.replace(/[{}\\]/g, "")}}`;
        if (FUNCS.has(t.trim())) return `\\${t.trim()} `;
        const scr = val(kid(pr, "m:scr")), sty = val(kid(pr, "m:sty"));
        const body = signs(t, o.inArray || inArray);
        if (scr === "double-struck") return `\\mathbb{${body}}`;
        if (scr === "script") return `\\mathcal{${body}}`;
        if (scr === "fraktur") return `\\mathfrak{${body}}`;
        if (sty === "b") return `\\mathbf{${body}}`;
        return body;
      }
      case "m:f": {
        const type = val(kid(kid(n, "m:fPr"), "m:type"));
        const a = part(n, "m:num", o), b = part(n, "m:den", o);
        if (type === "lin") return `${a}/${b}`;
        if (type === "noBar") return `\\begin{matrix}${a} \\\\ ${b}\\end{matrix}`;
        return `\\frac${g(a)}${g(b)}`;
      }
      case "m:sSup": return `${g(part(n, "m:e", o))}^${g(part(n, "m:sup", o))}`;
      case "m:sSub": return `${g(part(n, "m:e", o))}_${g(part(n, "m:sub", o))}`;
      case "m:sSubSup": return `${g(part(n, "m:e", o))}_${g(part(n, "m:sub", o))}^${g(part(n, "m:sup", o))}`;
      case "m:sPre": return `{}_${g(part(n, "m:sub", o))}^${g(part(n, "m:sup", o))}${g(part(n, "m:e", o))}`;
      case "m:rad": { const deg = hidden(kid(n, "m:radPr"), "m:degHide") ? "" : part(n, "m:deg", o); return `\\sqrt${deg ? `[${deg}]` : ""}${g(part(n, "m:e", o))}`; }
      case "m:nary": {
        const pr = kid(n, "m:naryPr"), ch = chrOf(pr, "∫");
        const sub = hidden(pr, "m:subHide") ? "" : part(n, "m:sub", o), sup = hidden(pr, "m:supHide") ? "" : part(n, "m:sup", o);
        return `${NARY[ch] || signs(ch)}${sub ? `_${g(sub)}` : ""}${sup ? `^${g(sup)}` : ""} ${part(n, "m:e", o)}`;
      }
      case "m:d": {
        const pr = kid(n, "m:dPr"), beg = chrOf(pr, "(", "m:begChr"), end = chrOf(pr, ")", "m:endChr"), sep = chrOf(pr, "|", "m:sepChr");
        const es = kids(n, "m:e").map((e) => all(e, o));
        // a matrix in brackets: the matrix of that kind
        const only = kids(n, "m:e").length === 1 && kids(n, "m:e")[0].c.length === 1 && kids(n, "m:e")[0].c[0].n === "m:m";
        const kind = { "()": "pmatrix", "[]": "bmatrix", "||": "vmatrix", "‖‖": "Vmatrix", "{}": "Bmatrix" }[beg + end];
        if (only && kind) return es[0].replace(/^\\begin\{matrix\}/, `\\begin{${kind}}`).replace(/\\end\{matrix\}$/, `\\end{${kind}}`);
        // a brace on the left of lines: cases
        if (beg === "{" && end === "" && kids(n, "m:e").length === 1 && /^\\begin\{(matrix|aligned)\}/.test(es[0])) return es[0].replace(/^\\begin\{(matrix|aligned)\}/, "\\begin{cases}").replace(/\\end\{(matrix|aligned)\}$/, "\\end{cases}");
        return `\\left${FENCE[beg] ?? beg}${es.join(sep === "|" ? " \\mid " : ` ${signs(sep)} `)}\\right${FENCE[end] ?? end}`;
      }
      case "m:m": return `\\begin{matrix}${kids(n, "m:mr").map((r) => kids(r, "m:e").map((e) => all(e, o)).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
      case "m:eqArr": return `\\begin{aligned}${kids(n, "m:e").map((e) => all(e, { ...o, inArray: true })).join(" \\\\ ")}\\end{aligned}`;
      case "m:acc": { const ch = chrOf(kid(n, "m:accPr"), "\u0302"); return `${ACC[ch] || "\\hat"}${g(part(n, "m:e", o))}`; }
      case "m:bar": return `${val(kid(kid(n, "m:barPr"), "m:pos")) === "top" ? "\\overline" : "\\underline"}${g(part(n, "m:e", o))}`;
      case "m:func": return `${part(n, "m:fName", o).trim()} ${part(n, "m:e", o)}`;
      case "m:limLow": { const e = part(n, "m:e", o).trim(), l = part(n, "m:lim", o); return /^\\(lim|max|min|sup|inf|liminf|limsup)$/.test(e) ? `${e}_${g(l)}` : `\\underset${g(l)}${g(e)}`; }
      case "m:limUpp": return `\\overset${g(part(n, "m:lim", o))}${g(part(n, "m:e", o))}`;
      case "m:groupChr": { const pr = kid(n, "m:groupChrPr"), ch = chrOf(pr, "⏟"), top = val(kid(pr, "m:pos")) === "top"; return `${ch === "⏞" || (top && ch !== "⏟") ? "\\overbrace" : "\\underbrace"}${g(part(n, "m:e", o))}`; }
      case "m:borderBox": return `\\boxed${g(part(n, "m:e", o))}`;
      case "m:box": case "m:phant": return part(n, "m:e", o);
      case "w:r": return signs((n.c || []).filter((k) => k.n === "w:t").map((k) => k.t || "").join(""), inArray);
      default: return n.n?.startsWith("m:") && !/Pr$/.test(n.n) ? all(n, o) : "";
    }
  }
  return one(node).replace(/ {2,}/g, " ").replace(/ ([}^_])/g, "$1").trim();
}
