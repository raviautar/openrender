// The documents an animation is drawn in, and the headers that hold them. No dependencies.
//
//   frameDocument()   the sandboxed frame on its page: our drawing code and nothing else. The file, its pictures and the
//                     time reach it over postMessage.
//   stillDocument()   one frame or several as a picture, for cards and for an agent's look (lib/look.mjs)
//   playDocument()    one .html file that plays by itself, with everything in it
//
// An SVG's markup and a code element's text are untrusted. An SVG is drawn as a picture, where no script runs. Code runs
// in these documents only: the frame has no origin (sandbox without allow-same-origin), no network of any kind and no
// frames, and the file that plays by itself says the same to the browser that opens it.

import fs from "./files.mjs";
import path from "node:path";
import { frameHeaders, originOf, inScript } from "./code-frame.mjs";

const PARTS = ["motion-time.js", "motion-path.js", "motion-draw.js", "motion-stage.js", "motion-frame.js", "motion-sound.js", "motion-player.js"];

// The modules as one plain script: each in a function of its own that gives what it exports. They are written for it:
// imports and exports at the start of a line, and only from one another.
export function bundle(viewer, names = PARTS) {
  const out = [];
  for (const name of names) {
    const gives = [];
    const js = fs.readFileSync(path.join(viewer, name), "utf8")
      .replace(/^import \{([^}]*)\} from "\.\/([\w-]+\.js)";$/gm, (_, list, from) => `const {${list.replace(/ as /g, ": ")}} = M[${JSON.stringify(from)}];`)
      .replace(/^export (async function|function|const|let) (\w+)/gm, (_, k, n) => { gives.push(n); return `${k} ${n}`; });
    if (/^(import|export)\b/m.test(js)) throw new Error(`${name}: an import or export the bundle can't read`);
    out.push(`M[${JSON.stringify(name)}] = (() => {\n${js}\nreturn {${gives.join(", ")}};\n})();`);
  }
  return `const M = {};\n${out.join("\n")}\n`.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

const CSP = (frame) => ["default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval'", "style-src 'unsafe-inline'", "img-src data: blob:", "media-src data: blob:", "font-src data: blob:", "connect-src 'none'", "worker-src 'none'", "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", ...(frame ? ["frame-ancestors 'self'", "webrtc 'block'", "sandbox allow-scripts"] : [])].join("; ");

export function headers(host) {
  return { ...frameHeaders(host, "svg", "none"), "connection-allowlist": "(response-origin); webrtc=block", "content-security-policy": CSP(true) };
}
// Its page's own policy: only its frame and itself (a version shown in its history) can be framed there.
export function motionPageCsp(host, id) {
  const o = originOf(host), e = encodeURIComponent(id);
  return `frame-src ${o}/a/${e}/run/ ${o}/a/${e}; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`;
}

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const page = (title, style, script, meta = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta}<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${style}</style></head><body><script>"use strict";\n${script}</script></body></html>\n`;

export const frameDocument = (js) => page("Animation", "html,body{margin:0;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%;pointer-events:none}", `${js}M["motion-frame.js"].startFrame();`);
export const stillDocument = (js, data, times, o) => page("Frames", "html,body{margin:0;background:#fff}canvas{display:block}", `${js}M["motion-player.js"].startStills(${inScript(data)}, ${JSON.stringify(times)}, ${JSON.stringify(o)});`);

const PLAYER = `html,body{margin:0;height:100%;background:#000;color:#f2f2f2;font:14px/1.3 system-ui,sans-serif}#play{position:fixed;inset:0;display:flex;flex-direction:column;background:#000}
#box{flex:1;min-height:0;display:grid;place-items:center;overflow:hidden;cursor:pointer}canvas{display:block}#bar{display:flex;align-items:center;gap:10px;padding:8px max(12px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:#16181c}
#bar button{min-width:44px;height:40px;border:0;border-radius:10px;background:#2a2d33;color:inherit;font:inherit;cursor:pointer;padding:0 12px;white-space:nowrap}#bar button[hidden]{display:none}#bar button:hover{background:#383c44}#bar :focus-visible{outline:2px solid #8ab4ff;outline-offset:2px}#at{flex:1;min-width:60px;accent-color:#f2f2f2}#tm{font-variant-numeric:tabular-nums;white-space:nowrap}`;
export const playDocument = (js, data, title) => page(title, PLAYER, `${js}M["motion-player.js"].startPlayer(${inScript(data)});`, `<meta http-equiv="Content-Security-Policy" content="${CSP(false)}"><meta name="referrer" content="no-referrer">`);
