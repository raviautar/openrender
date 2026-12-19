// The frame a doc's diagrams are drawn in on the page, and the headers that hold it: as for a code render's Mermaid
// (lib/code-frame.mjs), and less still, since nothing here comes from the web. No dependencies.
//
// Only two scripts run, both ours: Mermaid and viewer/doc-diagram-frame.js. A diagram's code reaches them as text, over
// postMessage. Should a hole in Mermaid ever let that text run or load something, it has no origin, no network of any
// kind and no frame to go to. The page says frame-src for this frame alone, so it can't be taken elsewhere either.

import { frameHeaders, originOf } from "./code-frame.mjs";

export const DIAGRAM_FRAME = "/viewer/doc-diagram.html";
const SCRIPTS = ["/viewer/vendor/code/mermaid.js", "/viewer/doc-diagram-frame.js"];

// A doc's page at /a/<id>: its frames are the diagrams' and itself.
export function docPageCsp(host, id) {
  const o = originOf(host);
  return `frame-src ${o}${DIAGRAM_FRAME} ${o}/a/${encodeURIComponent(id)}; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`;
}

export function diagramFrame(host) {
  const o = originOf(host);
  return {
    html: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;font-family:system-ui,sans-serif}</style><body>${SCRIPTS.map((s) => `<script src="${s}"></script>`).join("")}`,
    headers: {
      ...frameHeaders(host, "mermaid", ""),
      "connection-allowlist": "(response-origin); webrtc=block",
      "content-security-policy": ["default-src 'none'", `script-src ${SCRIPTS.map((s) => o + s).join(" ")}`, "style-src 'unsafe-inline'", "connect-src 'none'", "worker-src 'none'", "frame-src 'none'", "object-src 'none'", "base-uri 'none'",
        "form-action 'none'", "frame-ancestors 'self'", "webrtc 'block'", "sandbox allow-scripts"].join("; "),
    },
  };
}
