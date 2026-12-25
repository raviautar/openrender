// Pictures of a doc's charts and diagrams for its exports: a diagram as SVG (HTML, PDF), either as PNG (Word). Drawn by
// the Chrome that also prints the PDF, in the same sandboxed frame as on the page (viewer/doc-diagram-frame.js). That
// Chrome opens one file and is started with every way to a network shut. Without a browser there are none, and an export says the block in words instead.

import fs, { exportsDir } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchArgs, sweep, logBrowserFailure } from "./thumbs.mjs";
import { openCdp } from "./cdp.mjs";
import { frameHtml } from "../viewer/doc-diagram.js";
import { chartPicture, readArt, isArt, PAPER } from "../viewer/doc-art.js";

const VIEWER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "viewer");
const MAX = 60;             // blocks drawn for one export
const KEEP = 200;
// Nothing is loaded here, from this computer or any other: every name is unknown, and every connection, the loopback's too,
// goes to a proxy that isn't there.
export const SHUT = ["--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--disable-quic",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp"];
const inPage = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");

// The page that does it: asks the frame for each diagram, then paints what is wanted as PNG.
function page(frame, nonce) {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="content-security-policy" content="default-src 'none'; script-src 'nonce-${nonce}'; img-src data:; style-src 'unsafe-inline'; frame-src 'self' about:">
<body><script nonce="${nonce}" src="job.js"></script><script nonce="${nonce}">
(async () => {
  const JOB = window.JOB, out = { diagrams: [], png: [] };
  const el = document.createElement("iframe");
  el.setAttribute("sandbox", "allow-scripts");
  el.style.cssText = "width:1400px;height:1000px;border:0";
  const waiting = new Map();
  let up;
  const ready = new Promise((ok) => { up = ok; });
  addEventListener("message", (ev) => {
    const o = ev.data;
    if (ev.source !== el.contentWindow || !o || o.ch !== "dg") return;
    if (o.ready) up(true); else if (o.broken) up(false); else { waiting.get(o.n)?.(o); waiting.delete(o.n); }
  });
  const within = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
  if (JOB.diagrams.length) {
    el.srcdoc = JOB.frame;
    document.body.append(el);
    if (await within(ready, 12000)) {
      for (let n = 0; n < JOB.diagrams.length; n++) {
        const r = await within(new Promise((ok) => { waiting.set(n, ok); el.contentWindow.postMessage({ or: 1, ch: "dg", n, code: JOB.diagrams[n], dark: false }, "*"); }), 8000);
        out.diagrams[n] = r && typeof r.svg === "string" ? { svg: r.svg, w: Number(r.w), h: Number(r.h) } : { error: String(r?.error || "it took too long") };
        if (!r) break;
      }
    }
    el.remove();
  }
  const paint = async ({ svg, src, w, h }) => {
    const img = new Image();
    img.src = src || "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    if (src) { w = img.naturalWidth || 300; h = img.naturalHeight || 150; }
    const c = document.createElement("canvas"), k = Math.min(3, Math.max(1, 1900 / w), 6000 / Math.max(w, h));
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return { png: c.toDataURL("image/png").split(",")[1], w, h };
  };
  for (const p of JOB.png) {
    const s = p.svg || p.src ? p : out.diagrams[p.diagram];
    try { out.png.push(s?.svg || s?.src ? await paint(s) : null); } catch { out.png.push(null); }
  }
  window.DONE = JSON.stringify(out);
})();
</script>`;
}

// scripts: what runs in the frame (the tests put an attacker there).
export function openArtPictures({ browser = null, scripts = null } = {}) {
  const cache = new Map();          // "svg|code" and "png|type|theme|text" -> what was drawn
  let queue = Promise.resolve();
  const keep = (k, v) => { cache.set(k, v); if (cache.size > KEEP) cache.delete(cache.keys().next().value); };
  const svgKey = (b) => `svg|${readArt(b).code}`;

  // (Not cdp.mjs's capture(): it runs the page's clock ahead, and the frame, in a process of its own, keeps real time.)
  async function ask(args, url) {
    let said = "";
    const b = openCdp(browser, args, { onStderr: (d) => { said = (said + d).slice(-4000); } });
    try {
      const { sessionId } = await b.page(1500, 1100);
      const r = await b.send("Page.navigate", { url }, sessionId);
      if (r.errorText) throw new Error(`could not open the page: ${r.errorText}`);
      for (const end = Date.now() + 60000; Date.now() < end;) {
        const { result } = await b.send("Runtime.evaluate", { expression: "window.DONE || ''", returnByValue: true }, sessionId);
        if (result?.value) return JSON.parse(result.value);
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("the page never said it was done");
    } catch (e) { e.said = said; throw e; } finally { b.close(); }
  }

  async function run(job) {
    const BASE = exportsDir();
    fs.mkdirSync(BASE, { recursive: true });
    const dir = fs.mkdtempSync(path.join(BASE, "art-")), profile = path.join(dir, "profile"), nonce = crypto.randomBytes(12).toString("hex");
    try {
      if (job.diagrams.length) {
        const own = scripts || ["vendor/code/mermaid.js", "doc-diagram-frame.js"].map((f) => fs.readFileSync(path.join(VIEWER, f), "utf8"));
        job.frame = frameHtml(own.map((code) => ({ nonce, code })), `'nonce-${nonce}'`);
      }
      fs.writeFileSync(path.join(dir, "job.js"), `window.JOB = ${inPage(job)};`);
      fs.writeFileSync(path.join(dir, "draw.html"), page(job.frame, nonce));
      const args = ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${profile}`];
      return await ask(launchArgs(args, SHUT), pathToFileURL(path.join(dir, "draw.html")).href);
    } finally { sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {})); }
  }

  async function draw(blocks, png, own, theme) {
    const pngKey = (b) => `png|${b.type}|${b.type === "chart" && theme !== PAPER ? JSON.stringify(theme) : ""}|${b.text}`;
    const arts = blocks.filter(isArt).slice(0, MAX), job = { diagrams: [], png: [] }, codes = [], pngs = [], drawn = new Map();
    for (const b of arts) {
      const wants = png && !cache.has(pngKey(b));
      if (b.type === "diagram") {
        const k = svgKey(b), known = cache.get(k), code = readArt(b).code;
        if (!code.trim() || known?.error) continue;
        if (!known && !codes.includes(k)) { codes.push(k); job.diagrams.push(code); }
        if (wants) { pngs.push(pngKey(b)); job.png.push(known ? known : { diagram: codes.indexOf(k) }); }
      } else if (wants) {
        const a = readArt(b), p = chartPicture(a, { w: Math.round(640 * (a.width || 100) / 100), font: "Arial, Helvetica, sans-serif", theme });
        if (p) { pngs.push(pngKey(b)); job.png.push(p); }
      }
    }
    const at = job.png.length, others = [...own];
    for (const [, src] of others) job.png.push({ src });
    if (browser && (job.diagrams.length || job.png.length)) {
      try {
        const r = await run(job);
        codes.forEach((k, i) => { const d = r.diagrams[i]; if (d?.svg || d?.error) keep(k, d); });
        others.forEach(([k], i) => { const p = r.png[at + i]; if (p) drawn.set(k, { png: Buffer.from(p.png, "base64"), w: p.w, h: p.h }); });
        pngs.forEach((k, i) => { const p = r.png[i]; if (p) keep(k, { png: Buffer.from(p.png, "base64"), w: p.w, h: p.h }); });
      } catch (e) { logBrowserFailure("doc pictures", e.said || "", e.message); }
    }
    const out = { svgs: new Map(), pngs: new Map(), errors: new Map(), own: drawn };
    for (const b of arts) {
      if (b.type === "diagram") { const d = cache.get(svgKey(b)); if (d?.svg) out.svgs.set(readArt(b).code, d); else if (d?.error) out.errors.set(readArt(b).code, d.error); }
      const p = png && cache.get(pngKey(b));
      if (p) out.pngs.set(b.text, p);
    }
    return out;
  }
  // {svgs: Map(a diagram's code -> {svg, w, h}), pngs: Map(a block's text -> {png, w, h}), errors: Map(code -> what
  // Mermaid said)} for the charts and diagrams in blocks. One browser at a time.
  // own: the doc's own pictures Word can't show (an SVG, a WebP), name -> data: URL; drawn in {own: Map(name -> {png, w, h})}.
  // theme: the colours a chart is drawn in (doc-art.js paperOf).
  return (blocks, { png = false, own = new Map(), theme = PAPER } = {}) => (queue = queue.then(() => draw(blocks, png, own, theme), () => draw(blocks, png, own, theme)));
}
