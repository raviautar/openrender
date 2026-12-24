// A link dragged in from another page (a tab, the bookmarks bar) and let go on a render. Chrome's own answer is to open
// the link in place of the render or in a new tab, over the work; a page here takes it or says why it doesn't.
// A drag that started in this page (words moved in a doc, a link in a board) isn't one: it begins with a dragstart
// here, and an outside one never does.

let fromHere = false;
if (typeof document !== "undefined") {
  document.addEventListener("dragstart", () => { fromHere = true; }, true);
  document.addEventListener("dragend", () => { fromHere = false; }, true);
  document.addEventListener("drop", () => { setTimeout(() => { fromHere = false; }, 0); }, true);
}

// Whether the drag is a link from elsewhere (and not files, which every kind takes on its own).
export function outsideLink(e) {
  const types = [...(e.dataTransfer?.types || [])];
  return !fromHere && types.includes("text/uri-list") && !types.includes("Files");
}

// The web address it carries, or "" (text/uri-list: one address a line, # starts a comment).
export function linkOf(e) {
  const list = (e.dataTransfer?.getData("text/uri-list") || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  return list.find((u) => /^https?:\/\/[^\s<>"]+$/i.test(u)) || "";
}

export const LINK_DROP_SAID = "A link isn't brought in by dropping it here: copy it and paste it where you want it";

// The page's own guard, last in line: an outside link nobody took is held back and one line says what to do.
export function guardLinkDrops(say) {
  const typing = (t) => !!t?.closest?.("input, textarea");
  window.addEventListener("dragover", (e) => {
    if (e.defaultPrevented || !outsideLink(e) || typing(e.target)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("drop", (e) => {
    if (e.defaultPrevented || !outsideLink(e) || typing(e.target)) return;
    e.preventDefault();
    say(LINK_DROP_SAID);
  });
}
