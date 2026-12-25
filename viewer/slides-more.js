// OpenRender slides: what comes after the deck's first look (viewer/later.js). The deck is there, and words are typed on a
// slide, without it: presenting, charts, pictures and files coming in, and the lines that say a doc, a sheet or a
// PowerPoint file changed since.

export { openPlayer } from "./present.js";
export { talkLink, phoneRemote } from "./talk.js";
export { importedLine } from "./slides-imported.js";
export { docLine } from "./deck-follow.js";
export { chartLine, sheetRows } from "./chart-line.js";
export { backLine } from "./deck-back.js";
export { readFrom } from "./chart-from.js";
export { chartHtml, specOf, lookOf, openChartEditor, START_ROWS } from "./slide-chart.js";
export { systemLook } from "./chart-system.js";
export { chartsInLook, chartsOnSystem } from "./deck-look-charts.js";
export { keepAside } from "./design-files.js";
export { webPicture } from "./doc-pictures.js";
