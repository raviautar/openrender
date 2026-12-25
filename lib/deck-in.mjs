// OpenRender: a PowerPoint file brought in as a deck (lib/pptx-read.mjs reads it): a new slides artifact with one ordinary
// slide per slide, its pictures under assets/, its notes, sections (the file's, else from its section slides), skipped
// slides and transitions, and what differs from the file (deck.json imported). No dependencies.
//
// isPptx(buf)                  whether a file is one, by what is in it and not by its name
// bring(buf, {title, file}) -> {id, slides, size, skipped: [sentence], notes: [sentence], made: [id]}
//
// title: the one asked for. file: the file's name, which says more than the title most files carry.
// Refused whole or made whole: when anything fails on the way, the new deck is taken away again.

import { StoreError } from "./store.mjs";
import { openZip, ZipTooBig, ZIP_LIMITS, zip } from "./zip.mjs";
import { readPptx, PPTX_LIMITS } from "./pptx-read.mjs";
import { TEMPLATE_ZIP } from "./pptx-template.mjs";

const OLD = (b) => b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0;
export function isPptx(buf, limits = {}) {
  if (OLD(buf)) return true;                       // an old or a locked Office file: refused with the reason, below
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) return false;
  try { return openZip(buf, { ...ZIP_LIMITS, ...limits }).some((f) => /^\/?ppt\/presentation\.xml$/i.test(f.name)); }
  catch (e) { return e instanceof ZipTooBig && buf.includes("ppt/presentation.xml"); }      // too much in it to list: refused with that reason
}

// limits: what a file may unpack to and how long reading it may take, less than on a laptop on the hosted site; pictures:
// how many it may bring (each is stored by itself there).
export function openDeckIn({ store, limits = {} }) {
  function bring(buf, { title = null, file = null } = {}) {
    let d;
    try { d = readPptx(buf, { limits: { ...PPTX_LIMITS, ...limits } }); } catch (e) {
      throw new StoreError(400, `Can't ${e instanceof ZipTooBig ? "import" : "read"} this file: ${e.message}`);
    }
    if (d.media.size > (limits.pictures || Infinity)) throw new StoreError(400, `Can't import this file: it has ${d.media.size.toLocaleString("en-US")} pictures and at most ${limits.pictures.toLocaleString("en-US")} fit here`);
    const text = (v) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, 200) : null);
    // Its own title only where it is one: PowerPoint names every file "PowerPoint Presentation".
    const own = /^(powerpoint presentation|presentation\d*|slide \d+|untitled.*)$/i.test(d.title) ? null : text(d.title);
    const a = store.create({ type: "slides", title: text(title) || (d.ours && own) || text(file) || own || "Imported presentation" });
    try {
      for (const [name, data] of d.media) store.writeFile(a.id, `assets/${name}`, data, { more: true });
      store.writeFile(a.id, "project/theme.css", d.theme, { more: true });
      for (const s of d.slides) store.writeFile(a.id, `project/slide-${s.id}.html`, s.html, { more: true });
      // the file's own masters and layouts (lib/pptx-template.mjs), for the PowerPoint made of it again: in one zip, so
      // on the site it is a file of the bucket written once, not text in the render's row rewritten at every save
      if (d.template?.files?.length) store.writeFile(a.id, TEMPLATE_ZIP, zip(d.template.files.map(([name, data]) => ({ name, data })), { deflate: true }), { more: true });
      // imported: what differs from the file, for the deck to say in one line (and an agent to read), only when something does
      store.writeFile(a.id, "project/deck.json", JSON.stringify({ v: 1, size: d.size, background: d.background, sections: d.sections, ...(d.sectionsMade ? { sectionsMade: d.sectionsMade } : {}), ...(d.report?.length ? { imported: d.report } : {}), ...(d.decor ? { decor: d.decor } : {}),
        // the file's layouts by name, for New Slide here and an agent; each slide's own
        ...(d.template ? { pptxLayouts: d.template.manifest.layouts.map(({ part, name, type }) => ({ part, name, type, ...d.starts?.[part] })) } : {}),
        slides: d.slides.map(({ id, notes, skip, transition, section, pptxLayout }) => ({ id, file: `slide-${id}.html`, notes, ...(section ? { section } : {}), ...(skip ? { skip } : {}), ...(transition ? { transition } : {}), ...(pptxLayout ? { pptxLayout } : {}) })) }, null, 2) + "\n");
    } catch (e) {
      try { store.unmake(a.id); } catch {}
      throw e;
    }
    return { id: a.id, slides: d.slides.length, size: d.size, skipped: d.skipped, notes: d.notes, made: [a.id] };
  }
  return { bring };
}
