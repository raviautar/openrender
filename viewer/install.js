// A render as an app of its own: a window with its name and the icon of its kind, opening on it (lib/app-manifest.mjs).
// Install as an app, under Details in the ··· menu, asks the browser where it lets a page ask (Chrome, Edge), and says
// where the browser's own command is elsewhere. The app is the same page: nothing on the computer, nothing
// running while it is closed, and no notices unless they are turned on in it (notices.js). An open page whose server stops
// answering says so until it is back.

import { esc, toast } from "./ui.js";

// The browser says once, when it likes, that the page can be installed: heard from the start, kept for the menu.
let offer = null, done = false;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; });
addEventListener("appinstalled", () => { offer = null; done = true; });

export const inApp = () => ["standalone", "minimal-ui", "window-controls-overlay"].some((m) => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;

// Where the command is in a browser that has no way to ask: {can, text}. nav, secure: for the tests.
export function installHow({ nav = navigator, secure = isSecureContext } = {}) {
  const ua = nav.userAgent || "", touch = nav.maxTouchPoints > 1;
  const ios = /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && touch);
  if (ios) return { can: true, text: "Tap Share, then Add to Home Screen." };
  if (/Firefox\//.test(ua)) return { can: false, text: "Firefox can't do this. Open the render in Chrome, Edge or Safari and install it from there." };
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return { can: true, text: "In Safari's menu bar choose File, then Add to Dock." };
  if (!secure) return { can: false, text: "The browser only installs pages from this computer's own address (http://localhost or http://127.0.0.1) or from an https one. Open the render there and try again." };
  if (/Android/.test(ua)) return { can: true, text: "In the browser's menu (⋮) choose Add to Home screen, then Install." };
  if (/Edg\//.test(ua)) return { can: true, text: "In Edge's menu (···) choose More tools, then Apps. If it's installed already, it opens from there." };
  return { can: true, text: "In the browser's menu (⋮) choose Cast, save and share, then Install page as app. If it's installed already, it says Open in there." };
}

export function installItems(A) {
  if (inApp()) return [];
  return [{ label: "Install as an app", icon: "open", onSelect: () => install(A) }];
}

async function install(A) {
  if (done) { toast("Installed. It's with your other apps."); return; }
  if (!offer) { tell(A); return; }
  const e = offer;
  offer = null;                                // it can be asked once
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === "accepted") toast(`“${A.title}” is an app now, in a window of its own`);
  } catch { tell(A); }
}

function tell(A) {
  const d = document.createElement("dialog"), how = installHow();
  d.className = "oa-dialog";
  d.setAttribute("aria-labelledby", "install-title");
  d.innerHTML = `<h2 id="install-title">Install as an app</h2><p>${how.can ? `“${esc(A.title)}” gets a window, a name and an icon of its own, and opens on this render. ` : ""}${esc(how.text)}</p>
    <div class="actions"><button type="button" class="btn primary">Close</button></div>`;
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("button")) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

// ---------- the server stops, or comes back

const WAIT = 4000;       // a restart takes a moment: nobody is told of that
let timer = null, bar = null, toldNewer = false, lookedNewer = 0;
export function serverState(there) {
  if (there) {
    clearTimeout(timer);
    timer = null;
    newerApp();
    if (!bar) return;
    bar.remove();
    bar = null;
    toast("OpenRender is back");
    return;
  }
  if (bar || timer) return;                    // (the browser tries again, and says so each time)
  timer = setTimeout(async () => {
    const mine = timer;
    // Only where nothing answers at all: a server that refuses or is busy is there.
    const answered = await fetch("/api/info", { cache: "no-store", signal: AbortSignal.timeout(5000) }).then(() => true, () => false);
    if (timer !== mine) return;
    timer = null;
    if (answered) return;
    bar = document.createElement("div");
    bar.className = "server-gone";
    bar.setAttribute("role", "status");
    const here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    bar.innerHTML = `<b>${here ? "OpenRender isn't running on this computer." : "This page can't reach OpenRender."}</b> ${here ? "Start it again and this page goes on by itself." : "It goes on by itself when OpenRender answers again."} Until then nothing new shows here.`;
    document.body.append(bar);
  }, WAIT);
}

// Back after it was gone, or after a night asleep (the stream is made anew, also when nobody saw it go): when the app's
// files are others than this page was opened with (an update), he is offered a reload, as this page goes on with the
// ones it has. Nothing reloads by itself: he may be typing.
async function newerApp(gap = 20000) {
  if (toldNewer || Date.now() - lookedNewer < gap) return;
  lookedNewer = Date.now();
  const { serverInfo } = await import("./share.js");
  const was = (await serverInfo())?.viewer;
  // (an older version put back may not say which files it has: that is another one too)
  const now = await fetch("/api/info", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!was || !now || now.viewer === was || toldNewer) return;
  toldNewer = true;
  toast("OpenRender was updated while this page was open. Reload to use the new version.", { ms: 60000, action: { label: "Reload", onClick: () => location.reload() } });
}

// The hosted site: nothing goes away there, and a page left open comes by every few seconds (viewer/artifact.js); a new
// version put up since it was opened is offered as a reload all the same, looked for once in ten minutes, not as it opens.
export const lookForNewer = () => { lookedNewer ||= Date.now(); return newerApp(10 * 60e3); };

// A part of the page that doesn't come when it is asked for: most often the app's files are others now, and this page's own
// are gone (an older version was put back). The reload is offered then, not at the next look.
globalThis.addEventListener?.("unhandledrejection", (e) => { if (/dynamically imported module|importing a module script failed/i.test(e.reason?.message)) newerApp(0); });

// ---------- in the app's own window

export function initApp() {
  if (!inApp()) return;
  document.body.classList.add("oa-app");
  // Home and other renders aren't this app: they open in the browser, and the window stays on its render.
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a || a.target || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    const to = new URL(a.href, location.href);
    if (to.origin === location.origin && to.pathname.replace(/\/$/, "") !== location.pathname.replace(/\/$/, "")) { e.preventDefault(); window.open(to.href, "_blank", "noopener"); }
  });
  // The window's title bar takes the page's own colour, light or dark.
  const meta = document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }));
  const paint = () => { meta.content = getComputedStyle(document.querySelector(".topbar")).backgroundColor; };
  paint();
  new MutationObserver(() => setTimeout(paint, 60)).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => setTimeout(paint, 60));
}
