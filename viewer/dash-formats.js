// OpenRender dashboards: the formats beyond the plain dashboard, inside the page's frame, after
// viewer/dash-runtime.js. Our own code, written from the formats' descriptions:
//
//   Visual short   a dashboard that plays: .vs holds chapters (.vs-ch), each paired in order with a caption (.vs-cap,
//                  sentences in .vs-s) and a chapter button (.vs-mk). The title chapter rests, whole, until Play or a
//                  chapter button; then each chapter plays for one second per 15 characters of its caption, plus one,
//                  its sentences taking their turns. dash.scenes[i](t, ctx) styles chapter i at its time t in seconds
//                  (Infinity: whole); ctx.cue(word) is the moment the caption reaches that word. Space plays and
//                  pauses, the arrows move between chapters, and the person picks their own speed. With
//                  prefers-reduced-motion every drawing is whole, only the fades move, and captions show in full.
//   Scrollyteller  .scrolly holds .scrolly-step sections beside a .scrolly-figure: each step reveals as it scrolls into
//                  view, .scrolly gets data-step, and a "scrolly:step" event ({detail: {i, el}}) lets the page change
//                  the figure. On a wide screen the figure stays in view beside the words; on a narrow one it stacks.
//   Letter         .letter is one narrow page of words, as a letter is: .letter-head (from, to, the day), a greeting, short
//                  paragraphs with the numbers in their sentences, a small .letter-fig here and there, .letter-sign. In
//                  print it is the sheet of paper itself, without a frame.
//   Read aloud     the one [data-read] element gets a Listen button (only when the app page says there is a voice for
//                  its language), read a paragraph at a time with the paragraph tinted: tables, controls and hidden
//                  parts skipped, an svg or role="img" read by its aria-label. Pause, resume and stop. The voice is
//                  the app page's (speechSynthesis there); this frame sends the words and shows where it is.
//
// window.__oaFormatChecks() lists what looks wrong in the markup, for the report.

(function () {
  "use strict";
  const parentWin = window.parent !== window ? window.parent : null;
  const STATIC = !!(window.__DASH || {}).static;
  const post = (msg) => { if (parentWin && !STATIC) try { parentWin.postMessage({ oa: "dash", ...msg }, "*"); } catch {} };
  const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
  const root = () => document.getElementById("dash-root");
  const hiddenEl = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { if (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true") return true; const cs = getComputedStyle(n); if (cs.display === "none" || cs.visibility === "hidden") return true; } return false; };
  const words = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
  let mode = (window.__DASH || {}).mode || "select";
  // whether single keys work: the app page says so with its list of keys
  const hasK = (keys) => !keys || (keys.list || []).some(([id, ...ks]) => id === "playShort" && ks.some((k) => k.base === "K"));
  let singles = hasK((window.__DASH || {}).keys);

  // A letter of this format, not a page's own class for one letter (an alphabet, a crossword, a key of a keyboard).
  const PARTS = ".letter-head,.letter-sign,.letter-fig", LETTER = `.letter:is([data-read],:has(${PARTS}))`;
  const lettersIn = (r) => [...r.querySelectorAll(".letter")].filter((el) => el.hasAttribute("data-read") || el.querySelector(PARTS));

  // the formats' own layout, under the page's: :where() keeps it easy to override
  const CSS = `
:where(.vs){position:relative;container-type:inline-size;display:flex;flex-direction:column;gap:12px}
:where(.vs-stage){position:relative;display:grid;min-height:min(70vh,560px)}
:where(.vs-ch){grid-area:1/1;transition:opacity .35s ease-out}
:where(.vs-ch[data-vs-wait]){opacity:0;pointer-events:none}
:where(.vs-draw){container-type:size;min-height:240px;flex:1}
:where(.vs-caps){position:relative;display:grid;min-height:3.2em;font-size:max(14px,2cqi);line-height:1.45}
:where(.vs-cap){grid-area:1/1;margin:0;transition:opacity .3s ease-out}
:where(.vs-cap[data-vs-wait]){opacity:0}
:where(.vs-s){transition:opacity .25s ease-out}
:where(.vs-s[data-vs-wait]){opacity:0;position:absolute}
:where(.vs-controls){display:flex;align-items:center;gap:8px;flex-wrap:wrap}
:where(.vs-play,.vs-mk){font:inherit;font-size:13px;border:1px solid var(--color-border-line,#d0d7e2);background:var(--color-panel,#fff);color:var(--color-fg,#152038);border-radius:999px;padding:4px 12px;cursor:pointer}
:where(.vs-mk[aria-current="true"]){border-color:currentColor;font-weight:600}
:where(.vs-speed){font:inherit;font-size:12px;margin-left:auto}
:where(.vs-progress){height:3px;background:var(--color-border-line,#d0d7e2);border-radius:2px;overflow:hidden}
:where(.vs-progress > i){display:block;height:100%;width:0;background:var(--color-fg,#152038)}
@container (max-width:560px){:where(.vs-caps){min-height:4.6em}}
@media (prefers-reduced-motion:reduce){:where(.vs-ch,.vs-cap,.vs-s,.scrolly-step){transition:none !important}}
.vs.vs-editing .vs-ch,.vs.vs-editing .vs-cap,.vs.vs-editing .vs-s{opacity:1 !important;position:static !important;pointer-events:auto !important}
.vs.vs-editing .vs-stage{display:flex;flex-direction:column;gap:24px}
@media print{.vs-ch,.vs-cap,.vs-s{opacity:1 !important;position:static !important}.vs-stage{display:block}.vs-ch{break-before:page}.vs-ch:first-child{break-before:auto}.vs-controls{display:none}}
:where(.scrolly){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:32px;align-items:start}
:where(.scrolly-figure){position:sticky;top:16px;min-height:50vh}
:where(.scrolly-steps){display:flex;flex-direction:column;gap:60vh;padding:20vh 0}
:where(.scrolly-step){opacity:.25;transform:translateY(12px);transition:opacity .45s ease-out,transform .45s ease-out}
:where(.scrolly-step.is-in){opacity:1;transform:none}
@media (max-width:720px){:where(.scrolly){grid-template-columns:1fr}:where(.scrolly-figure){top:0;z-index:1;background:var(--color-bg,#fff);min-height:0}:where(.scrolly-steps){gap:40vh;padding:10vh 0}}
@media (prefers-reduced-motion:reduce){:where(.scrolly-step){transform:none}}
@media print{.scrolly{display:block}.scrolly-figure{position:static}.scrolly-steps{gap:0;padding:0}.scrolly-step{opacity:1 !important;transform:none !important;break-before:page}}
:where(${LETTER}){box-sizing:border-box;width:100%;max-width:680px;margin:0 auto;padding:clamp(20px,8vw,64px) clamp(18px,8vw,68px);background:var(--color-panel,#fff);font-size:16px;line-height:1.65}
:where(${LETTER}) :where(p,ul,ol){margin:0 0 1.05em}
:where(${LETTER}) :where(h2){font-size:1.05em;margin:1.8em 0 .5em}
:where(.letter-head){display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 24px;margin:0 0 2.4em;font-size:14px;color:var(--color-fg-muted,#5b6886)}
:where(.letter-fig){margin:1.6em 0}
:where(.letter-fig figcaption){margin-top:6px;font-size:13px;line-height:1.5;color:var(--color-fg-muted,#5b6886)}
:where(.letter-sign){margin-top:2.2em}
@media print{${LETTER}{max-width:none !important;padding:0 !important;background:none !important;box-shadow:none !important;border:0 !important}.letter-fig{break-inside:avoid}.letter-sign{break-inside:avoid;break-before:avoid}}
.oa-listen{display:inline-flex;align-items:center;gap:8px;margin:0 0 10px;font:13px/1 var(--font-anthropic-sans,system-ui,sans-serif)}
.oa-listen button{font:inherit;border:1px solid var(--color-border-line,#d0d7e2);background:var(--color-panel,#fff);color:var(--color-fg,#152038);border-radius:999px;padding:6px 12px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.oa-listen .oa-read-where{color:var(--color-fg-muted,#5b6886)}
.oa-read-now{background:color-mix(in srgb,var(--color-ok,#2f7d5b) 16%,transparent);border-radius:4px;box-shadow:0 0 0 3px color-mix(in srgb,var(--color-ok,#2f7d5b) 16%,transparent)}
@media print{.oa-listen{display:none}}
`;
  function addCss() {
    if (document.getElementById("oa-formats-css")) return;
    const s = document.createElement("style");
    s.id = "oa-formats-css";
    s.textContent = CSS;
    (document.head || document.documentElement).insertBefore(s, (document.head || document.documentElement).firstChild);
  }

  // ================================================================ Visual short

  const shorts = [];
  function Short(el) {
    const S = { el, i: 0, t: 0, playing: false, ended: false, speed: 1, last: 0, raf: 0, errors: [] };
    const chs = () => Array.from(el.querySelectorAll(".vs-ch"));
    const caps = () => Array.from(el.querySelectorAll(".vs-cap"));
    let controls = el.querySelector(".vs-controls");
    if (!controls) { controls = document.createElement("div"); controls.className = "vs-controls"; el.append(controls); }
    let play = el.querySelector(".vs-play");
    if (!play) { play = document.createElement("button"); play.setAttribute("type", "button"); play.className = "vs-play"; controls.insertBefore(play, controls.firstChild); }
    play.setAttribute("data-read-pause", "");
    let marks = Array.from(el.querySelectorAll(".vs-mk"));
    if (!marks.length) {
      chs().forEach((ch, k) => { const b = document.createElement("button"); b.type = "button"; b.className = "vs-mk"; b.textContent = ch.getAttribute("data-label") || (k ? `Part ${k}` : "Title"); controls.append(b); });
      marks = Array.from(el.querySelectorAll(".vs-mk"));
    }
    marks.forEach((b) => { if (b.tagName === "BUTTON" && !b.type) b.type = "button"; b.setAttribute("data-read-move", ""); });
    let speed = el.querySelector(".vs-speed");
    if (!speed) {
      speed = document.createElement("select");
      speed.className = "vs-speed oa-vs-own";
      speed.setAttribute("aria-label", "Speed");
      speed.innerHTML = [0.75, 1, 1.25, 1.5, 2].map((v) => `<option value="${v}"${v === 1 ? " selected" : ""}>${v}×</option>`).join("");
      controls.append(speed);
    }
    let bar = el.querySelector(".vs-progress");
    if (!bar) { bar = document.createElement("div"); bar.className = "vs-progress"; bar.setAttribute("aria-hidden", "true"); bar.innerHTML = "<i></i>"; controls.parentNode.insertBefore(bar, controls.nextSibling); }

    const sentences = (cap) => { const list = Array.from(cap.querySelectorAll(".vs-s")).filter((s) => !s.hasAttribute("hidden")); return list.length ? list : [cap]; };
    const textOf = (cap) => sentences(cap).map(words).join(" ");
    const duration = (k) => { const c = caps()[k]; return c ? words({ textContent: textOf(c) }).length / 15 + 1 : 3; };
    function starts(k) {
      const c = caps()[k];
      if (!c) return [];
      let at = 0;
      return sentences(c).map((s) => { const t0 = at; at += (words(s).length + 1) / 15; return t0; });
    }
    function cue(k, word) {
      const c = caps()[k];
      if (!c) return 0;
      const text = textOf(c).toLowerCase();
      const j = text.indexOf(String(word || "").toLowerCase());
      return j < 0 ? 0 : j / 15;
    }
    const scenes = () => (Array.isArray(window.dash?.scenes) ? window.dash.scenes : Array.isArray(window.scenes) ? window.scenes : []);
    function scene(k, t) {
      const fn = scenes()[k];
      if (typeof fn !== "function") return;
      const ch = chs()[k];
      try { fn(reduced() ? Infinity : t, { el: ch, i: k, cue: (w) => cue(k, w), reduced: reduced() }); }
      catch (e) { if (S.errors.length < 5) S.errors.push({ what: `scene ${k} threw: ${e && e.message ? e.message : e}`, where: ch && ch.id ? "#" + ch.id : `.vs-ch ${k + 1}` }); }
    }
    function show() {
      const k = S.i, editing = el.classList.contains("vs-editing");
      chs().forEach((ch, j) => {
        const on = j === k || editing;
        if (on) { ch.removeAttribute("data-vs-wait"); ch.removeAttribute("aria-hidden"); ch.inert = false; }
        else { ch.setAttribute("data-vs-wait", ""); ch.setAttribute("aria-hidden", "true"); ch.inert = true; }
      });
      const st = starts(k);
      caps().forEach((c, j) => {
        if (j === k || editing) c.removeAttribute("data-vs-wait"); else c.setAttribute("data-vs-wait", "");
        const ss = sentences(c);
        // at rest, ended or under reduced motion a caption shows whole; playing or paused, its sentences take turns
        const whole = editing || reduced() || j !== k || (!S.playing && (S.t === Infinity || S.ended));
        ss.forEach((s, n) => {
          if (s === c) return;
          const on = whole || (S.t >= st[n] && (n === ss.length - 1 || S.t < st[n + 1]));
          if (on) s.removeAttribute("data-vs-wait"); else s.setAttribute("data-vs-wait", "");
        });
      });
      marks.forEach((b, j) => b.setAttribute("aria-current", j === k ? "true" : "false"));
      const label = S.playing ? "Pause" : S.ended ? "Replay" : "Play";
      play.textContent = label;
      play.setAttribute("aria-label", label);
      el.classList.toggle("vs-playing", S.playing);
      const d = duration(k);
      const fill = bar.querySelector("i");
      if (fill) fill.style.width = `${S.ended ? 100 : S.t === Infinity ? 0 : Math.min(100, (S.t / d) * 100)}%`;
    }
    function frame(now) {
      if (!S.playing) return;
      const dt = Math.min(0.25, (now - S.last) / 1000) * S.speed;
      S.last = now;
      S.t += dt;
      const d = duration(S.i);
      if (S.t >= d) {
        scene(S.i, Infinity);
        if (S.i < chs().length - 1) { S.i++; S.t = 0; scene(S.i, 0); }
        else { S.t = Infinity; S.playing = false; S.ended = true; show(); return; }
      } else scene(S.i, S.t);
      show();
      S.raf = requestAnimationFrame(frame);
    }
    function start(k = S.i, t = 0) {
      S.i = Math.max(0, Math.min(chs().length - 1, k));
      S.t = t; S.ended = false; S.playing = true;
      scene(S.i, t);
      S.last = performance.now();
      cancelAnimationFrame(S.raf);
      S.raf = requestAnimationFrame(frame);
      show();
    }
    function pause() { if (!S.playing) return; S.playing = false; cancelAnimationFrame(S.raf); show(); }
    function toggle() { if (S.playing) pause(); else if (S.ended) start(0, 0); else start(S.i, S.t === Infinity ? 0 : S.t); }
    function go(k) { if (k < 0 || k >= chs().length) return; start(k, 0); }
    function rest() {
      // the title chapter, whole, until someone presses Play or picks a chapter
      S.i = 0; S.t = Infinity; S.playing = false; S.ended = false;
      scene(0, Infinity);
      show();
    }
    play.addEventListener("click", (e) => { e.preventDefault(); toggle(); });
    marks.forEach((b, j) => b.addEventListener("click", (e) => { e.preventDefault(); go(j); }));
    speed.addEventListener("change", () => { S.speed = Number(speed.value) || 1; });
    // drawings redrawn by the data keep the state the scene gave them
    let again = 0;
    new MutationObserver(() => { if (again) return; again = requestAnimationFrame(() => { again = 0; scene(S.i, S.playing ? S.t : S.t === Infinity || S.ended ? Infinity : S.t); }); }).observe(el.querySelector(".vs-stage") || el, { childList: true, subtree: true });
    S.toggle = toggle; S.go = go; S.pause = pause; S.rest = rest; S.show = show;
    S.next = () => go(Math.min(chs().length - 1, S.i + 1));
    S.prev = () => go(Math.max(0, S.i - 1));
    S.editing = (on) => { el.classList.toggle("vs-editing", on); if (on) { pause(); chs().forEach((_, k) => scene(k, Infinity)); } show(); };
    rest();
    return S;
  }

  document.addEventListener("keydown", (e) => {
    if (!shorts.length || mode === "pencil") return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable='true']")) return;
    const S = shorts[0];
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (e.key === " " && t && t.closest && t.closest("button, a[href], summary"))) return;      // (Space presses the button it is on)
    if (e.key === " " || (e.key.toLowerCase() === "k" && singles)) { e.preventDefault(); S.toggle(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); S.next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); S.prev(); }
  });

  // ================================================================ Scrollyteller

  function Scrolly(el) {
    const steps = Array.from(el.querySelectorAll(".scrolly-step"));
    let cur = -1;
    const pick = (i) => {
      if (i === cur || i < 0) return;
      cur = i;
      el.setAttribute("data-step", String(i));
      steps.forEach((s, k) => { if (k === i) s.setAttribute("data-step-now", ""); else s.removeAttribute("data-step-now"); });
      el.dispatchEvent(new CustomEvent("scrolly:step", { bubbles: true, detail: { i, el: steps[i] } }));
    };
    if (!("IntersectionObserver" in window)) { steps.forEach((s) => s.classList.add("is-in")); pick(0); return; }
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { en.target.classList.add("is-in"); pick(steps.indexOf(en.target)); }
    }, { rootMargin: "-40% 0px -40% 0px", threshold: 0 });
    steps.forEach((s) => io.observe(s));
    // the first step shows before anyone scrolls
    if (steps[0]) { steps[0].classList.add("is-in"); pick(0); }
  }

  // ================================================================ Read aloud

  const SKIP_READ = new Set(["TABLE", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "OPTION", "LABEL", "CANVAS", "VIDEO", "AUDIO", "IFRAME"]);
  const BLOCK = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "FIGCAPTION", "DT", "DD", "PRE", "SECTION", "ARTICLE", "DIV", "UL", "OL", "FIGURE", "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV", "DL"]);
  // (dash-read.js names figures and charts: a figure is read as the words it shows, a chart by that name)
  const isImg = (el) => { const is = el.getAttribute("aria-roledescription"); return is === "chart" || (is !== "figure" && (el.tagName.toLowerCase() === "svg" || el.getAttribute("role") === "img")); };
  const skipped = (el) => SKIP_READ.has(el.tagName) || el.classList.contains("oa-ui") || el.classList.contains("oa-listen") || hiddenEl(el);
  const langOf = (el) => (el.closest("[lang]")?.getAttribute("lang") || document.documentElement.lang || "en");
  // the words of a part: its text, with each drawing said by its label
  function readText(el) {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) { out += n.data; return; }
      if (n.nodeType !== 1 || skipped(n)) return;
      if (isImg(n)) { const l = n.getAttribute("aria-label"); if (l) out += ` ${l}. `; return; }
      const block = BLOCK.has(n.tagName) || n.tagName === "BR";
      if (block) out += " ";
      for (const c of n.childNodes) walk(c);
      if (block) out += " ";
    };
    walk(el);
    return out.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  }
  // the parts, in order: each a paragraph (or a data-read-step, read as one)
  function partsOf(box) {
    const out = [];
    const add = (el, text) => { if (text) out.push({ el, text, lang: langOf(el) }); };
    const walk = (el) => {
      if (skipped(el)) return;
      if (el.hasAttribute("data-read-step")) { add(el, readText(el)); return; }
      if (isImg(el)) {
        const fig = el.closest("figure");
        if (fig && fig !== el && box.contains(fig) && words(fig.querySelector("figcaption") || { textContent: "" })) return;
        add(el, el.getAttribute("aria-label") || "");
        return;
      }
      const kids = Array.from(el.children);
      const hasBlock = kids.some((k) => BLOCK.has(k.tagName) || isImg(k) || k.hasAttribute("data-read-step") || SKIP_READ.has(k.tagName));
      if (!hasBlock) { add(el, readText(el)); return; }
      // a block with blocks inside: loose words between them read as their own part
      let loose = "";
      const flush = () => { const t = loose.replace(/\s+/g, " ").trim(); if (t) add(el, t); loose = ""; };
      for (const n of el.childNodes) {
        if (n.nodeType === 3) { loose += n.data; continue; }
        if (n.nodeType !== 1) continue;
        if (BLOCK.has(n.tagName) || isImg(n) || n.hasAttribute("data-read-step") || SKIP_READ.has(n.tagName)) { flush(); walk(n); }
        else if (!skipped(n)) loose += readText(n) + " ";
      }
      flush();
    };
    walk(box);
    return out;
  }
  const R = { box: null, ok: false, phase: null, parts: [], i: -1, ui: null, own: null };
  const stamp = () => {
    const r = root();
    if (!r) return;
    r.setAttribute("data-dash-read", !R.box ? "unavailable" : !R.ok ? "unavailable" : R.phase && R.phase !== "ended" ? "reading" : "ready");
    if (R.phase) r.setAttribute("data-dash-read-phase", R.phase); else r.removeAttribute("data-dash-read-phase");
  };
  function readUi() {
    if (!R.box) return;
    R.own = document.querySelector("#dash-root [data-read-play]");
    if (R.own) { if (R.ok) R.own.removeAttribute("hidden"); else R.own.setAttribute("hidden", ""); if (!R.own.__oa) { R.own.__oa = true; R.own.addEventListener("click", () => (R.phase === "playing" ? pauseRead() : R.phase === "paused" ? resumeRead() : startRead())); } }
    if (!R.ui) { R.ui = document.createElement("div"); R.ui.className = "oa-ui oa-listen"; R.box.parentNode.insertBefore(R.ui, R.box); }
    if (!R.ok || R.own) R.ui.setAttribute("hidden", ""); else R.ui.removeAttribute("hidden");
    if (!R.ok || R.own) return;
    const icon = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const SPEAK = icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>');
    if (!R.phase || R.phase === "ended") R.ui.innerHTML = `<button type="button" data-a="listen">${SPEAK}Listen</button>`;
    else R.ui.innerHTML = `<button type="button" data-a="${R.phase === "paused" ? "resume" : "pause"}">${R.phase === "paused" ? icon('<path d="M8 5.5v13l10-6.5z"/>') + "Resume" : icon('<path d="M8 5v14M16 5v14"/>') + "Pause"}</button><button type="button" data-a="stop">${icon('<rect x="6" y="6" width="12" height="12" rx="1.5"/>')}Stop</button><span class="oa-read-where">${R.i >= 0 ? `${R.i + 1} of ${R.parts.length}` : "Starting"}</span>`;
    R.ui.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => ({ listen: startRead, pause: pauseRead, resume: resumeRead, stop: stopRead })[b.dataset.a]()));
  }
  function startRead() {
    if (!R.ok || !R.box) return;
    R.parts = partsOf(R.box);
    if (!R.parts.length) return;
    R.i = -1; R.phase = "starting";
    post({ t: "speak", parts: R.parts.map((p) => ({ text: p.text, lang: p.lang })) });
    stamp(); readUi();
  }
  function pauseRead() { post({ t: "speak-pause" }); }
  function resumeRead() { post({ t: "speak-resume" }); }
  function stopRead() { post({ t: "speak-stop" }); }
  function spoken(m) {
    for (const p of R.parts) { p.el.classList.remove("oa-read-now"); p.el.removeAttribute("data-dash-read-now"); }
    R.phase = m.phase === "stopped" ? null : m.phase;
    R.i = typeof m.i === "number" ? m.i : R.i;
    const p = R.parts[R.i];
    if (p && R.phase && R.phase !== "ended") {
      p.el.classList.add("oa-read-now");
      if (p.el.hasAttribute("data-read-step")) p.el.setAttribute("data-dash-read-now", "");
      const box = p.el.getBoundingClientRect();
      if (box.top < 0 || box.bottom > innerHeight) p.el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    }
    if (!R.phase || R.phase === "ended") R.i = -1;
    stamp(); readUi();
  }

  // ================================================================ checks for the report

  function checks() {
    const out = [];
    const r = root();
    if (!r) return out;
    const form = document.querySelector('meta[name="dash-form"]')?.getAttribute("content");
    for (const el of r.querySelectorAll(".vs")) {
      const where = el.id ? "#" + el.id : ".vs";
      const n = el.querySelectorAll(".vs-ch").length, c = el.querySelectorAll(".vs-cap").length, k = el.querySelectorAll(".vs-mk:not(.oa-vs-own)").length;
      if (!n) out.push({ what: "a Visual short has no chapters: each is a .vs-ch", where });
      if (c !== n) out.push({ what: `a Visual short pairs each .vs-ch with one .vs-cap: ${n} chapters, ${c} captions`, where });
      if (k && k !== n) out.push({ what: `a Visual short pairs each .vs-ch with one .vs-mk: ${n} chapters, ${k} chapter buttons`, where });
      for (const b of el.querySelectorAll(".vs-mk")) if (words(b).length > 24) out.push({ what: `a chapter's label is short (it shares a line with the controls): "${words(b).slice(0, 40)}…"`, where });
      el.querySelectorAll(".vs-ch").forEach((ch, i) => {
        const f = ch.querySelector("a[href], button, input, select, textarea, [tabindex]");
        if (f) out.push({ what: `nothing in a chapter takes focus, but chapter ${i + 1} holds a ${f.tagName.toLowerCase()}`, where: ch.id ? "#" + ch.id : `.vs-ch ${i + 1}` });
      });
      el.querySelectorAll(".vs-cap").forEach((cap, i) => {
        const cs = getComputedStyle(cap);
        if (cap.hasAttribute("hidden") || cs.display === "none" || cs.visibility === "hidden") out.push({ what: `caption ${i + 1} is hidden by display, visibility or hidden: a caption waits with opacity, so a voice and a screen reader still get it`, where: `.vs-cap ${i + 1}` });
      });
      const caps = el.querySelector(".vs-caps");
      if (caps && !caps.getAttribute("lang") && !caps.closest("[lang]:not(html)")) out.push({ what: ".vs-caps names its language with lang", where });
      const sc = Array.isArray(window.dash?.scenes) ? window.dash.scenes : null;
      if (sc && sc.length !== n) out.push({ what: `dash.scenes has ${sc.length} scenes for ${n} chapters`, where });
      if (form === "dashboard") out.push({ what: 'a Visual short is <meta name="dash-form" content="freeform">', where: "the page's head" });
    }
    for (const S of shorts) for (const e of S.errors) out.push(e);
    for (const el of r.querySelectorAll(".scrolly")) {
      const where = el.id ? "#" + el.id : ".scrolly";
      if (el.querySelectorAll(".scrolly-step").length < 2) out.push({ what: "a Scrollyteller has two or more .scrolly-step sections", where });
      if (!el.querySelector(".scrolly-figure")) out.push({ what: "a Scrollyteller has one .scrolly-figure that stays in view beside its steps", where });
    }
    for (const el of lettersIn(r)) {
      const where = el.id ? "#" + el.id : ".letter", figs = el.querySelectorAll(".letter-fig").length, paras = [...el.querySelectorAll("p, li")].filter((p) => !p.closest(".letter-head, .letter-fig") && words(p));
      if (!el.querySelector(".letter-sign")) out.push({ what: "a letter ends with who it is from: a .letter-sign", where });
      if (paras.length < 3) out.push({ what: "a letter is told in paragraphs: a greeting, what happened, what comes next", where });
      if (figs > 3) out.push({ what: `a letter has three small figures at most; this one has ${figs}. More belongs in a Visual analysis`, where });
      const long = paras.find((p) => words(p).length > 900);
      if (long) out.push({ what: `a paragraph of a letter is a few sentences; this one has ${words(long).length} characters: "${words(long).slice(0, 40)}…"`, where });
      if (form === "dashboard") out.push({ what: 'a letter is <meta name="dash-form" content="freeform">', where: "the page's head" });
    }
    const reads = r.querySelectorAll("[data-read]");
    if (reads.length > 1) out.push({ what: `one element is marked data-read; there are ${reads.length}`, where: "[data-read]" });
    return out;
  }
  window.__oaFormatChecks = checks;

  // ================================================================ start, and the app page's messages

  window.addEventListener("message", (e) => {
    if (e.source !== parentWin) return;
    const m = e.data;
    if (!m || m.oa !== "dash") return;
    if (m.t === "mode") {
      mode = m.mode;
      for (const S of shorts) { if (m.mode === "pencil") S.editing(true); else { if (S.el.classList.contains("vs-editing")) { S.editing(false); S.rest(); } if (m.mode === "sources") S.pause(); } }
    }
    if (m.t === "keys") singles = hasK(m);
    if (m.t === "pause-piece") for (const S of shorts) S.pause();
    if (m.t === "voice") { R.ok = !!m.ok; stamp(); readUi(); }
    if (m.t === "spoken") spoken(m);
    if (m.t === "print") for (const S of shorts) { S.pause(); S.editing(true); }
    if (m.t === "afterprint") for (const S of shorts) { S.editing(false); S.rest(); }
  });

  function start() {
    const r = root();
    if (!r) return;
    const any = r.querySelector(".vs, .scrolly, [data-read]") || lettersIn(r).length;
    if (!any) { r.setAttribute("data-dash-read", "unavailable"); return; }
    addCss();
    for (const el of r.querySelectorAll(".vs")) shorts.push(Short(el));
    if (mode === "pencil") for (const S of shorts) S.editing(true);
    for (const el of r.querySelectorAll(".scrolly")) Scrolly(el);
    R.box = r.querySelector("[data-read]");
    stamp();
    if (R.box) post({ t: "readable", lang: langOf(R.box) });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 0));
  else setTimeout(start, 0);

  window.__oaFormats = { shorts, partsOf, checks, spoken, R };
})();
