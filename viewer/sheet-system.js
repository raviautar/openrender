// A sheet on a design system: the system's colours first in Fill and Text colour, its font in the cells and its colours in
// the charts. A cell keeps a colour as a plain #hex, so Excel and an older OpenRender show it too; one that is a colour the
// system had is drawn as what the system has now (follow, lib/ds.mjs sheetLook). Also used for what is exported.
//   look: {title, colors: [{name, value}], font, fontFaces, charts: [hex], follow: {hex it had: hex it has}}
import { esc } from "./ui.js";

const HOUSE = `"Public Sans", system-ui, sans-serif`;
const low = (c) => (typeof c === "string" ? c.toLowerCase() : c);

export function sheetSystem({ redraw }) {
  let look = null;
  const S = {
    get look() { return look; },
    get font() { return look?.font || HOUSE; },
    get charts() { return look?.charts?.length ? look.charts : null; },
    // a colour as it shows
    hue: (c) => look?.follow?.[low(c)] || c,
    // the system's colours over the others in a colour menu
    swatches(what, cur) {
      if (!look?.colors?.length) return "";
      const now = low(S.hue(cur));
      return `<div class="sx-own"><div class="menu-head">${esc(look.title)}</div><div class="cc-grid sx-cc">${look.colors.map((c) => `<button type="button" class="cc${now && now === low(c.value) ? " on" : ""}" data-c="${esc(c.value)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"><span style="${what === "fill" ? `background:${esc(c.value)}` : `background:transparent;color:${esc(c.value)}`}">${what === "fill" ? "" : "A"}</span></button>`).join("")}</div></div>`;
    },
    set(next) {
      look = next && Array.isArray(next.colors) ? next : null;
      let el = document.getElementById("oa-sheet-system");
      if (!look) el?.remove();
      else {
        if (!el) { el = document.createElement("style"); el.id = "oa-sheet-system"; document.head.append(el); }
        el.textContent = look.fontFaces || "";
      }
      redraw();
      // the cells are drawn, not laid out: the font has to be asked for, and they are drawn again once it is here
      if (look?.font) for (const w of ["400", "600"]) document.fonts?.load(`${w} 14px ${look.font}`).then(redraw, () => {});
    },
  };
  return S;
}
