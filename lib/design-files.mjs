// OpenRender: a design as a file and back: the parts in one place for the server (lib/http.mjs).
//
//   run(id, {format: "html" | "source" | "pptx", board, page, fonts}) -> {body, type, name, left}
//   bring(buf, {title}) -> a new design from a .zip
//
// left: what could not come along, as [{what, why, boards: [title]}], short enough to go in a header.

import { openDesignOut } from "./design-out.mjs";
import { openDesignPptx } from "./design-pptx.mjs";
import { openDesignIn } from "./design-in.mjs";

const FORMATS = ["html", "source", "pptx"];
const cut = (s, n) => { const c = [...String(s)]; return c.length > n ? `${c.slice(0, n).join("")}…` : c.join(""); };
// At most 12 of them, with at most 5 artboards each.
const brief = (left) => {
  const out = left.slice(0, 12).map((l) => ({ what: cut(l.what, 100), why: cut(l.why, 140), boards: l.boards.slice(0, 5).map((b) => cut(b, 40)), ...(l.boards.length > 5 ? { more: l.boards.length - 5 } : {}) }));
  while (encodeURIComponent(JSON.stringify(out)).length > 6000) out.pop();
  return out;
};

export function openDesignFiles({ store, ds, viewer, slides, exporter, origin, fetchWeb, limits }) {
  const out = openDesignOut({ store, ds, viewer, ...(fetchWeb ? { fetchWeb } : {}) });
  const powerpoint = openDesignPptx({ out, slides, exporter, origin });
  async function run(id, { format, board = null, page = null, fonts = null }) {
    const part = { board: board == null ? null : String(board), page: page == null ? null : String(page) };
    let r;
    if (format === "html") { const h = await out.standalone(id, part); r = { body: Buffer.from(h.html), type: "text/html; charset=utf-8", name: h.name, left: h.left }; }
    else if (format === "source") { const z = out.source(id); r = { body: z.zip, type: "application/zip", name: z.name, left: z.left }; }
    else r = await powerpoint.run(id, { ...part, fonts });
    return { ...r, left: brief(r.left) };
  }
  return { FORMATS, run, bring: openDesignIn({ store, ds, limits }).bring };
}
