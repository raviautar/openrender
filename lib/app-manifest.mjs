// OpenRender: a render as an app of its own. The web app manifest of one render (/a/<id>/app.webmanifest): its name, the icon
// of its kind, a window of its own that opens on it. No dependencies.
//
// It asks for nothing more than that window: no notifications, no files or links it would open, no sharing into it, and
// no service worker, which installing doesn't need. So nothing runs while the window is closed, and nothing of a render
// is kept outside this server. It names the render, so lib/gate.mjs answers it to our own pages only.

import { MARKS } from "./page-head.mjs";
import { oneOf } from "../viewer/ui.js";

// A system's dock has room for a few letters: whole words of the title, as many as fit.
function shortName(name) {
  if ([...name].length <= 14) return name;
  const cut = [...name].slice(0, 14).join("").replace(/\s+\S*$/, "").trim();
  return cut || [...name].slice(0, 14).join("");
}

export const manifestUrl = (id) => `/a/${encodeURIComponent(id)}/app.webmanifest`;
export const appIcon = (type, size = "mask") => `/viewer/icons/${MARKS.includes(type) ? type : "design"}-${size}.png`;

export function appManifest(a) {
  const name = String(a.title || "").replace(/\s+/g, " ").trim().slice(0, 200) || oneOf(a), at = `/a/${encodeURIComponent(a.id)}`;
  const png = (size, sizes, purpose) => ({ src: appIcon(a.type, size), sizes, type: "image/png", purpose });
  return {
    id: at, name, short_name: shortName(name), description: `${oneOf(a)} in OpenRender`,
    start_url: at, scope: at, display: "standalone",
    background_color: "#ffffff", theme_color: "#ffffff",
    icons: [png("192", "192x192", "any"), png("512", "512x512", "any"), png("mask", "512x512", "maskable")],
  };
}
