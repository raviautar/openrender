// A deck made from a PowerPoint file says, in one quiet line over its slides, what differs from the file: a font this
// computer may not have, a chart kept as a picture, a part left out. Only when something does (deck.json imported, written
// by lib/deck-in.mjs), each with the slide to go to. It goes for good in this browser with its ×.
//
// importedLine({stage, id, deck(), go(slideId), shown()}) -> {update(), el}: update after each read of the deck.

import { icon, esc } from "./ui.js";

export function importedLine({ stage, id, deck, go, shown = () => {} }) {
  const key = `oa-imported-seen:${id}`;
  const line = document.createElement("div");
  line.className = "deck-imported";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let open = false;
  const seen = () => { try { return localStorage.getItem(key) === "1"; } catch { return false; } };

  function items() {
    const d = deck(), ids = d?.slides?.map((s) => s.id) || [];
    return (Array.isArray(d?.imported) ? d.imported : [])
      .filter((r) => r && typeof r.text === "string" && r.text.trim())
      .map((r) => ({ text: r.text.trim(), slides: (Array.isArray(r.slides) ? r.slides : []).filter((s) => ids.includes(s)).map((s) => ({ id: s, n: ids.indexOf(s) + 1 })) }));
  }
  const links = (r) => r.slides.slice(0, 6).map((s) => `<button type="button" class="text-btn" data-go="${esc(s.id)}">Slide ${s.n}</button>`).join("")
    + (r.slides.length > 6 ? `<span class="more">and ${r.slides.length - 6} more</span>` : "");

  // shown(): it came or went, or changed its height (the slide makes room)
  function update() {
    const was = line.hidden ? -1 : line.offsetHeight;
    paint();
    if ((line.hidden ? -1 : line.offsetHeight) !== was) shown();
  }
  function paint() {
    const all = items();
    if (!all.length || seen()) { line.hidden = true; return; }
    const first = all[0], rest = all.length - 1;
    line.innerHTML = `<span class="lead">From PowerPoint:</span><span class="it">${esc(first.text)}</span>${links(first)}`
      + (rest ? `<button type="button" class="text-btn" data-more aria-expanded="${open}">${open ? "Fewer" : `${rest} more`}</button>` : "")
      + `<button type="button" class="icon-btn deck-imported-x" aria-label="Done with this" data-tip="Done with this">${icon("x", 14)}</button>`
      + (open && rest ? `<ul class="rest">${all.slice(1).map((r) => `<li><span class="it">${esc(r.text)}</span>${links(r)}</li>`).join("")}</ul>` : "");
    line.hidden = false;
  }

  line.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.go) go(b.dataset.go);
    else if (b.hasAttribute("data-more")) { open = !open; update(); }
    else if (b.classList.contains("deck-imported-x")) { try { localStorage.setItem(key, "1"); } catch {} update(); }
  });
  // keys on it stay with it (the deck's own shortcuts don't take them)
  // its own keys stay its own (an arrow on its buttons isn't the next slide); F6 goes on round the page's areas
  line.addEventListener("keydown", (e) => { if (e.key !== "F6") e.stopPropagation(); });
  line.addEventListener("pointerdown", (e) => e.stopPropagation());
  return { update, el: line };
}
