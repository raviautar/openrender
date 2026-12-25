import { parseAddr } from "../viewer/sheet-formula.js";
import { chartSaved } from "../viewer/sheet-shape.js";

// A sheet's file, one cell per line, so a person or an agent can read it and a diff shows what changed.
export function sheetText(s) {
  const lines = ["{", '  "cells": {'];
  let keys = Object.keys(s.cells || {});
  // Row by row. Each address is read once, and mostly they are in order: a long sheet is written out with every edit.
  const at = keys.map((k) => { const p = parseAddr(k); return p.r * 1e5 + p.c; });
  if (at.some((x, i) => i && x < at[i - 1])) keys = keys.map((_, i) => i).sort((a, b) => at[a] - at[b]).map((i) => keys[i]);
  keys.forEach((k, i) => lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(s.cells[k])}${i < keys.length - 1 ? "," : ""}`));
  lines.push("  },");
  const rest = ["cols", "rows", "frozen", "merges", "tables", "charts", "cf", "protectedRanges", ...["groups", "views", "sources"].filter((k) => s[k]?.length)];
  rest.forEach((k, i) => lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(k === "charts" && s.charts ? s.charts.map(chartSaved) : s[k] ?? (k === "frozen" ? { rows: 0, cols: 0 } : k === "cols" || k === "rows" ? {} : []))}${i < rest.length - 1 ? "," : ""}`));
  lines.push("}");
  return lines.join("\n") + "\n";
}
