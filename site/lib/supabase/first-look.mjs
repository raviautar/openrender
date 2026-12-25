// What a render's page shows before its styles and scripts are there: its title in the bar, and under it a doc's first
// lines, a sheet's first rows or a deck's cover, from the row's card (host.mjs cardOf). On a slow phone those take four
// seconds, a white page until then; this comes with the page itself. The page's own styles go behind it in the body, so
// nothing holds it back (a browser draws what stands before a stylesheet there), and it goes when the page is open.
//
//   firstLook(html, {kind, title, look, cover}) -> the page with it; look: the card's preview, cover: its picture's address
//
// Only in a page sent to the render's owner, like the page's title (host-page.mjs). No state, no imports.

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const COVER = /^\/thumbs\/[0-9a-f]{16}-(\d{1,5})x(\d{1,5})\.jpg$/;

// The colours, sizes and places are the page's own, so nothing moves as it opens: viewer/theme.css (light, dark, chosen or
// the computer's), artifact.css, doc.css, whiteboard.css and sheet-grid.js. A phone's are those under 760 px. What the card
// can't say (how long the rest of a cut paragraph is, how high a table) is where a doc's first look ends.
const LIGHT = "--g:#ffffff;--s:#edf2fb;--i:#121a33;--m:#5b6886;--l:#dbe4f3;--h:#f6f9ff", DARK = "--g:#151d30;--s:#10182a;--i:#e5ebf9;--m:#9aa7c4;--l:#26314a;--h:#0e1422";
const CSS = `html body.opening::after{content:"";position:fixed;top:42px;left:0;z-index:91;height:2px;width:34%;border-radius:2px;background:#3d6df2;opacity:0;pointer-events:none;animation:opening 1.3s 1s ease-in-out infinite}@keyframes opening{from{opacity:1;transform:translateX(-100%)}to{opacity:1;transform:translateX(300%)}}
@media (prefers-reduced-motion:reduce){html body.opening::after{width:100%;animation-name:opening-still}}@keyframes opening-still{from,to{opacity:.35}50%{opacity:1}}
#first-look{${LIGHT};position:fixed;inset:0;z-index:90;overflow:hidden;background:var(--s);color:var(--i);font:14px/1.45 "Public Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #first-look{${DARK}}}:root[data-theme="dark"] #first-look{${DARK}}
#first-look.is-doc,#first-look.is-whiteboard{background:var(--g)}#first-look.is-data{background:var(--h)}#first-look *{box-sizing:border-box}
#first-look .fl-bar{position:relative;height:44px;padding:0 220px 0 115px;border-bottom:1px solid var(--l);background:var(--g);font-weight:500;font-size:13.5px;line-height:43px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#first-look .fl-bar svg{position:absolute;left:13px;top:13px;color:var(--m)}
#first-look .fl-doc{width:min(640px,100% - 40px);margin:0 auto;padding-top:93px;font-size:16px;line-height:1.65}
#first-look .fl-doc p{position:relative;margin:0;padding:1px 0;min-height:calc(1.6em + 2px);word-break:break-word}#first-look .fl-doc .p{margin-top:12px}
#first-look .fl-doc .h{margin-top:20px;font:600 18.5px/1.3 "Source Serif 4","Iowan Old Style",Georgia,serif}#first-look .fl-doc .h1{margin-top:36px;font-size:28px}#first-look .fl-doc .h2{margin:30px 0 2px;font-size:23px}#first-look .fl-doc .h4{margin-top:14px;font-size:16px}#first-look .fl-doc :is(.h5,.h6){margin-top:10px;font-size:14px}
#first-look .fl-doc .fl-t{margin:0 0 10px;font:600 34px/1.2 "Source Serif 4","Iowan Old Style",Georgia,serif;letter-spacing:-.01em}#first-look .fl-doc .fl-t.own{padding:0;min-height:0;font-weight:500}#first-look .fl-doc .own+p,#first-look .fl-doc :is(.fl-t,.h)+.p,#first-look .fl-doc .in{margin-top:0}
#first-look .fl-doc .li{padding-left:24px}#first-look .fl-doc .number{padding-left:33px}#first-look .fl-doc .p+.li:not(.in){margin-top:6px}#first-look .fl-doc :is(.bullet:not(.in)+:is(.number,.check),.number:not(.in)+:is(.bullet,.check),.check:not(.in)+:is(.bullet,.number)):not(.in){margin-top:8px}
#first-look .fl-doc .li::before{content:attr(data-n);position:absolute;left:0;width:24px;text-align:center}#first-look .fl-doc .number::before{width:28px;text-align:right}
#first-look .fl-doc .check::before{left:3px;top:6.3px;width:15px;height:15px;box-sizing:border-box;border:1.5px solid var(--m);border-radius:4px;color:#fff;font-size:10px;line-height:12px}#first-look .fl-doc .done::before{content:"✓";background:#3d6df2;border-color:#3d6df2}#first-look .fl-doc .done{color:var(--m);text-decoration:line-through}
#first-look .fl-sheet,#first-look .fl-cover,#first-look.fl-other .fl-in{display:none}
@media (max-width:760px){html body.opening::after{top:50px}#first-look .fl-bar{height:52px;padding:0 119px 0 40px;font-weight:600;font-size:15px;line-height:51px;text-align:center}#first-look .fl-bar svg{left:17px;top:17px}
#first-look.is-doc .fl-bar{padding-right:186px}#first-look.is-slides .fl-bar,#first-look.is-design .fl-bar{padding-right:162px}#first-look.is-design .fl-bar,#first-look.is-whiteboard .fl-bar{line-height:35px}
#first-look .fl-doc{padding-top:20px}#first-look .fl-doc .fl-t.own{font-size:28px}
#first-look:not(.fl-other) .fl-sheet{display:block;padding-top:44px;background:var(--g)}#first-look .fl-sheet table{table-layout:fixed;border-collapse:collapse;width:690px;border-top:1px solid var(--l);font-size:13px}
#first-look .fl-sheet td,#first-look .fl-sheet th{height:23px;padding:0 5px;border:1px solid var(--l);overflow:hidden;white-space:nowrap;font-weight:400;text-align:left}#first-look .fl-sheet th{background:var(--s);color:var(--m);text-align:center;font-size:12px}#first-look .fl-sheet td,#first-look .fl-sheet th{line-height:20px}#first-look .fl-sheet tr:first-child th{height:24px}#first-look .fl-sheet .n{text-align:right}#first-look .fl-sheet .b{font-weight:600}
#first-look:not(.fl-other) .fl-cover{display:block;position:absolute;left:36px;width:calc(100% - 72px);height:auto;background:#fff;top:calc(50% - 60px);transform:translateY(-50%)}}`;

const HOME = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/></svg>';
const CUT = 120, DOT = ["•", "◦", "▪"];      // (the card keeps so many characters of a block)
function docHtml({ title, look }) {
  const lines = [], all = Array.isArray(look?.lines) ? look.lines : [];
  for (const x of all) {
    const k = String(x?.k), h = /^h[1-6]$/.test(k), li = /^(bullet|number|check)$/.test(k), n = Math.min(8, Math.max(0, Number(x?.n) || 0));
    if (typeof x?.t !== "string" || !(h || li || k === "p")) break;
    lines.push(`<p class="${h ? `h ${k}` : li ? `li ${k}` : k}${n ? " in" : ""}${x.c ? " done" : ""}"${n ? ` style="margin-left:${n * 26}px"` : ""}${li ? ` data-n="${k === "bullet" ? DOT[Math.min(n, 2)] : k === "number" ? `${Number(x.num) || 1}.` : ""}"` : ""}>${esc(x.t)}</p>`);
    if (x.t.length >= CUT) break;
  }
  // A doc whose first line is another big heading has its own title over it; one an agent wrote starts with the title (doc.js dupTitle).
  return `<div class="fl-doc fl-in"><p class="fl-t${all[0]?.k === "h1" ? " own" : ""}">${esc(title)}</p>${lines.join("")}</div>`;
}
function sheetHtml({ look }) {
  const rows = (Array.isArray(look?.rows) ? look.rows : []).filter(Array.isArray);
  if (!rows.some((r) => r.length)) return "";
  const cell = (c) => `<td class="${c?.n ? "n" : ""}${c?.b ? " b" : ""}">${esc(c?.t)}</td>`;
  return `<div class="fl-sheet fl-in"><table><colgroup><col style="width:45px">${'<col style="width:92px">'.repeat(7)}</colgroup><tr><th></th>${[..."ABCDEFG"].map((x) => `<th>${x}</th>`).join("")}</tr>${Array.from({ length: 34 }, (_, i) => `<tr><th>${i + 1}</th>${Array.from({ length: 7 }, (_, c) => cell(rows[i]?.[c])).join("")}</tr>`).join("")}</table></div>`;
}
function coverHtml({ cover }) {
  const m = COVER.exec(cover || "");
  return m ? `<img class="fl-cover fl-in" alt="" fetchpriority="high" width="${m[1]}" height="${m[2]}" src="${cover}">` : "";
}

export function firstLook(html, { kind, title, look = null, cover = null }) {
  const at = /<body class="opening">/.exec(html), head = at ? html.indexOf("</head>") : -1;
  if (head < 0 || head > at.index) return html;
  const sheets = [], bare = html.slice(0, head).replace(/<link rel="stylesheet" [^>]*>\n?/g, (l) => (sheets.push(l.trim()), ""));
  if (!sheets.length) return html;
  const name = String(title || "").replace(/\s+/g, " ").trim(), body = at.index + at[0].length;
  const inside = kind === "doc" ? docHtml({ title: name, look }) : kind === "sheet" ? sheetHtml({ look }) : kind === "slides" ? coverHtml({ cover }) : "";
  return `${bare}<style>${CSS}</style>${html.slice(head, body)}<div id="first-look" class="is-${esc(kind)}" aria-hidden="true"><script>${PLACE}</script><div class="fl-bar" dir="auto">${HOME}${esc(name)}</div>${inside}</div>\n${sheets.join("\n")}${html.slice(body)}`;
}

// In the page: only the title where it opens somewhere else than at its start (a link to a place in it, the tab or the
// place in the text somebody had last), and away with all of it when it is open.
const PLACE = String.raw`(function () {
  var b = document.body, l = document.getElementById("first-look"), id = location.pathname.split("/").pop(), k, i;
  try {
    id = decodeURIComponent(id);
    if (location.hash || location.search) l.classList.add("fl-other");
    for (i = 0; i < localStorage.length; i++) {
      k = localStorage.key(i);
      if (k.indexOf(id) > 0 && (/^oa-(doc|sheet)-tab-/.test(k) && !/1$/.test(localStorage.getItem(k)) || /^oa-doc-pos-/.test(k))) l.classList.add("fl-other");
    }
  } catch (e) {}
  new MutationObserver(function (_, o) { if (!b.classList.contains("opening")) { o.disconnect(); l.remove(); } }).observe(b, { attributes: true, attributeFilter: ["class"] });
})()`;
