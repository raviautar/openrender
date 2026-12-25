// OpenRender sheet page: what comes after the first look (viewer/later.js). A sheet is read, and a cell typed in, without
// it: charts, comments on cells, version history, import and export, pivots, sources, notes and links, what an
// error or a sum is made of, trying numbers, words after an =.
//
// Each part draws the sheet as it is when it is made. Until then sheet.js has stand-ins in their places on X.

import { createMenus } from "./sheet-menus.js";
import { createSide } from "./sheet-side.js";
import { createNotes } from "./sheet-notes.js";
import { createSaid } from "./sheet-saidbox.js";
import { createPivotPanel } from "./sheet-pivot-panel.js";
import { createWhose } from "./sheet-whose.js";
import { createFix } from "./sheet-fix.js";
import { createTrace } from "./sheet-trace.js";
import { createTryout } from "./sheet-try.js";
import { createSources } from "./sheet-source.js";

// X: the page's controller (viewer/sheet.js); redraw: the grid, after a source filled cells
export function createParts(X, { redraw }) {
  X.whose = createWhose(X);
  X.fix = createFix(X);
  X.trace = createTrace(X);
  X.tryout = createTryout(X);
  X.sources = createSources(X, { redraw });
  X.menus = X.ownMenus ||= createMenus(X);      // (they may be in already: sheet.js)
  X.side = createSide(X);
  X.pivot = createPivotPanel(X);
  X.notes = createNotes(X);
  X.said = createSaid(X);
  X.whose.update();
}
