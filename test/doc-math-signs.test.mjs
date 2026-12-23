// The hundred signs and shapes a school or university paper uses most, each read without a problem and drawn as it
// should look: the character it is, or the shape it makes (a fraction, a root, limits under and over, a matrix). In
// MathML for the page and the PDF, and in Word's own equations. And what somebody sees who types one that's wrong, or
// one the reader doesn't know: never an empty spot; it is shown as typed and said.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mathml, omml, problems } from "../viewer/doc-math.js";

// [LaTeX, what the MathML must hold (characters or tags)]
const SIGNS = [
  // Greek
  ["\\alpha + \\beta", ["α", "β"]], ["\\gamma\\delta\\epsilon", ["γ", "δ", "ϵ"]], ["\\theta = \\pi/2", ["θ", "π"]], ["\\lambda\\mu\\sigma", ["λ", "μ", "σ"]],
  ["\\phi \\varphi \\psi \\omega", ["ϕ", "φ", "ψ", "ω"]], ["\\Delta x", ["Δ"]], ["\\Sigma \\Omega \\Gamma", ["Σ", "Ω", "Γ"]], ["\\rho\\tau\\chi\\eta", ["ρ", "τ", "χ", "η"]],
  // operations
  ["a + b - c", ["+", "−"]], ["a \\times b", ["×"]], ["a \\cdot b", ["⋅"]], ["a \\div b", ["÷"]], ["\\pm 1 \\mp 2", ["±", "∓"]],
  ["a / b", ["/"]], ["a \\circ b", ["∘"]], ["a \\oplus b \\otimes c", ["⊕", "⊗"]],
  // relations
  ["a = b", ["="]], ["a \\neq b", ["≠"]], ["a < b > c", ["&lt;", "&gt;"]], ["a \\leq b \\geq c", ["≤", "≥"]], ["a \\le b \\ge c", ["≤", "≥"]],
  ["a \\approx b", ["≈"]], ["a \\equiv b", ["≡"]], ["a \\sim b", ["∼"]], ["a \\propto b", ["∝"]], ["a \\ll b \\gg c", ["≪", "≫"]],
  ["a \\cong b", ["≅"]], ["a \\simeq b", ["≃"]], ["a \\not= b", ["=\u0338"]], ["a \\leqslant b", ["⩽"]], ["a \\perp b \\parallel c", ["⊥", "∥"]],
  // arrows and logic
  ["x \\to 0", ["→"]], ["A \\Rightarrow B", ["⇒"]], ["A \\Leftrightarrow B", ["⇔"]], ["A \\implies B", ["⟹"]], ["A \\iff B", ["⟺"]],
  ["x \\mapsto x^2", ["↦"]], ["\\forall x \\exists y", ["∀", "∃"]], ["\\neg p \\land q \\lor r", ["¬", "∧", "∨"]], ["A \\leftarrow B", ["←"]],
  ["A \\longrightarrow B", ["⟶"]], ["\\therefore x", ["∴"]],
  // sets
  ["x \\in A", ["∈"]], ["x \\notin A", ["∉"]], ["A \\subset B \\subseteq C", ["⊂", "⊆"]], ["A \\cup B \\cap C", ["∪", "∩"]], ["A \\setminus B", ["∖"]],
  ["\\emptyset", ["∅"]], ["\\mathbb{R}", ["ℝ"]], ["\\mathbb{N} \\mathbb{Z} \\mathbb{Q} \\mathbb{C}", ["ℕ", "ℤ", "ℚ", "ℂ"]],
  ["\\{1, 2, 3\\}", ["{", "}"]], ["A^c", ["<msup>"]], ["\\mathcal{O}(n)", ["𝒪", '<mo stretchy="false">(</mo>']],
  // calculus
  ["\\infty", ["∞"]], ["\\partial f", ["∂"]], ["\\nabla f", ["∇"]], ["\\int_0^1 f(x)\\,dx", ["∫", "<msubsup>", "<mspace"]], ["\\iint_D", ["∬"]], ["\\oint_C", ["∮"]],
  ["\\sum_{i=1}^{n} i", ["∑", "<munderover>"]], ["\\prod_{k=1}^{n} k", ["∏", "<munderover>"]], ["\\lim_{x \\to 0} f(x)", ["lim", "<munder>"]],
  ["\\frac{dy}{dx}", ["<mfrac>"]], ["\\frac{\\partial f}{\\partial x}", ["<mfrac>", "∂"]], ["f'(x)", ["′"]], ["f''(x)", ["′′"]], ["\\dot{x} \\ddot{x}", ["˙", "¨"]],
  // shapes
  ["\\frac{a}{b}", ["<mfrac>"]], ["\\dfrac{1}{2}", ["<mfrac>"]], ["\\frac12", ["<mfrac><mn>1</mn><mn>2</mn></mfrac>"]], ["\\sqrt{x}", ["<msqrt>"]], ["\\sqrt[3]{x}", ["<mroot>"]],
  ["x^2", ["<msup>"]], ["x_i", ["<msub>"]], ["x_i^2", ["<msubsup>"]], ["e^{i\\pi} + 1 = 0", ["<msup>", "π"]], ["\\binom{n}{k}", ['linethickness="0"', "("]],
  ["\\left( \\frac{a}{b} \\right)", ['fence="true"', "<mfrac>"]], ["\\left[ x \\right]", ["[", "]"]], ["\\left| x \\right|", ["|"]], ["\\| v \\|", ["‖"]],
  ["\\langle u, v \\rangle", ["⟨", "⟩"]], ["\\lfloor x \\rfloor \\lceil y \\rceil", ["⌊", "⌋", "⌈", "⌉"]],
  ["\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}", ["<mtable>", "<mtr>", "("]], ["\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}", ["<mtable>", "["]],
  ["\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}", ["<mtable>", "|"]], ["|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}", ["<mtable", 'columnalign="left"']],
  ["\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}", ['columnalign="right"', 'columnalign="left"']], ["\\begin{align} x &= 1 \\end{align}", ["<mtable"]],
  ["\\begin{equation} E = mc^2 \\end{equation}", ["<msup>"]], ["\\begin{gather} a \\\\ b \\end{gather}", ["<mtr>"]],
  // accents and fonts
  ["\\vec{v}", ["<mover>", "→"]], ["\\hat{\\theta}", ["<mover>", "^"]], ["\\bar{x}", ["<mover>", "‾"]], ["\\overline{AB}", ["<mover>", "‾"]], ["\\tilde{x}", ["~"]],
  ["\\underline{x}", ["border-bottom"]], ["\\mathbf{F} = m\\mathbf{a}", ["𝐅", "𝐚"]], ["\\text{if } x > 0", ["<mtext>if\u00a0</mtext>"]], ["\\mathrm{d}x", ['mathvariant="normal"']],
  ["\\overbrace{a+b}^{n}", ["⏞", "<mover>"]], ["\\underbrace{x+y}_{2}", ["⏟"]], ["\\xrightarrow{f}", ["⟶", "<mover>"]], ["\\overset{!}{=}", ["<mover>"]], ["\\boxed{x=1}", ["border:1px solid"]],
  // functions and the rest
  ["\\sin x + \\cos y", ["<mi>sin</mi>", "<mi>cos</mi>"]], ["\\tan\\theta", ["tan"]], ["\\log_2 n", ["log", "<msub>"]], ["\\ln x", ["ln"]], ["\\exp(x)", ["exp"]],
  ["\\max_{i} a_i", ["max", "<munder>"]], ["\\det A", ["det"]], ["\\operatorname{Var}(X)", ["Var"]], ["a \\equiv b \\pmod{n}", ["mod", "("]], ["\\gcd(a,b)", ["gcd"]],
  ["\\ldots \\cdots \\vdots \\ddots", ["…", "⋯", "⋮", "⋱"]], ["90^\\circ", ["∘"]], ["50\\%", ["%"]], ["\\hbar \\ell", ["ℏ", "ℓ"]], ["\\angle ABC", ["∠"]], ["\\triangle ABC", ["△"]],
  ["a \\quad b \\qquad c", ['width="1em"', 'width="2em"']], ["x \\, y \\; z", ['width="0.17em"', 'width="0.28em"']],
];

test("the hundred signs and shapes of a school or university paper: read without a problem, drawn as they should look", () => {
  assert.ok(SIGNS.length >= 100, `${SIGNS.length} of them`);
  for (const [tex, want] of SIGNS) {
    assert.deepEqual(problems(tex), [], tex);
    const m = mathml(tex);
    assert.doesNotMatch(m, /<merror>/, tex);
    for (const w of want) assert.ok(m.includes(w), `${tex}: ${w} in ${m}`);
    // Word's equation: the same signs, every tag closed.
    const o = omml(tex), open = (o.match(/<m:[A-Za-z]+(?=[ >])(?![^>]*\/>)/g) || []).length, close = (o.match(/<\/m:[A-Za-z]+>/g) || []).length;
    assert.equal(open, close, `${tex}: ${o}`);
    assert.doesNotMatch(o, /<m:nor\/>.*\\[A-Za-z]/, `${tex}: nothing left as typed in ${o}`);
  }
});

test("a formula that's wrong shows as typed, in red, and says what is wrong: never an empty spot", () => {
  for (const [tex, said] of [["}", "a } without its {"], ["x^{2", "a { without its }"], ["\\frac{a}", "\\frac with a part missing"], ["\\sqrt", "\\sqrt with nothing after it"],
    ["\\left( x", "\\left without \\right"], ["x \\right)", "\\right without \\left"], ["\\begin{pmatrix} 1 & 2", "\\begin{pmatrix} without \\end"]]) {
    assert.ok(problems(tex).includes(said), `${tex}: ${problems(tex)}`);
    const m = mathml(tex);
    assert.ok(m.includes(`<merror><mtext>${tex.replace(/&/g, "&amp;")}</mtext></merror>`), `${tex}: ${m}`);
    assert.ok(omml(tex).includes(tex.replace(/&/g, "&amp;")), `${tex} in Word as typed`);
  }
});

test("a command the reader doesn't know shows as typed with what is in its braces, and the rest is drawn", () => {
  const tex = "\\foo{x}[2]{y} + \\frac{1}{2}";
  assert.deepEqual(problems(tex), ["\\foo"]);
  const m = mathml(tex);
  assert.ok(m.includes("<merror><mtext>\\foo{x}[2]{y}</mtext></merror>"), m);
  assert.match(m, /<mfrac><mn>1<\/mn><mn>2<\/mn><\/mfrac>/);
  assert.match(omml(tex), /\\foo\{x\}/);
});

// As a browser draws them: it knows no mathvariant but "normal" and no menclose, and grows every bracket in a row to the
// tallest thing in it.
test("drawn in a browser as on paper: ℝ not R, brackets their own size, a space after sin, a box and an underline", () => {
  assert.ok(!/mathvariant="(double-struck|bold|script|fraktur)"/.test(mathml("\\mathbb{R} + \\mathbf{v} + \\mathcal{L} + \\mathfrak{g}")));
  assert.ok(mathml("\\mathfrak{g} \\mathscr{H} \\mathbb{1}").includes("𝔤") && mathml("\\mathscr{H}").includes("ℋ") && mathml("\\mathbb{1}").includes("𝟙"));
  // the brackets of f(x) stay small next to an integral; \left( \right) grow
  const integral = mathml("\\int_0^1 f(x)\\,dx");
  assert.ok(integral.includes('<mo stretchy="false">(</mo>') && integral.includes('<mo stretchy="false">)</mo>'), integral);
  assert.ok(!mathml("\\left( \\frac{a}{b} \\right)").includes('stretchy="false"'));
  assert.ok(mathml("|x| = 1").includes('<mo stretchy="false" lspace="0" rspace="0">|</mo>'));
  // sin x has a thin space, sin(x) none, and so do log_2 n and max_i a_i
  assert.match(mathml("\\sin x"), /<mo>&#x2061;<\/mo><\/mrow><mspace width="0.1667em"\/><mi>x<\/mi>/);
  assert.ok(!mathml("\\sin(x)").includes("<mspace"));
  assert.ok(mathml("\\log_2 n").includes("<mspace") && mathml("\\max_{i} a_i").includes("<mspace"));
  assert.match(mathml("\\boxed{x=1}"), /<mrow style="border:1px solid currentColor;padding:2px 4px">/);
  assert.match(mathml("\\underline{x}"), /border-bottom:1px solid currentColor/);
  assert.match(mathml("\\lambda_{\\min}"), /<msub><mi>λ<\/mi><mrow><mi>min<\/mi><mo>&#x2061;<\/mo><\/mrow><\/msub>/);
  assert.ok(mathml("\\text{ if }").includes("<mtext>\u00a0if\u00a0</mtext>"));
});
