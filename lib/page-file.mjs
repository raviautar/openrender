// A file that only a page itself can make, for an agent or the shell: a dashboard as one .html or a PDF, a diagram or an
// SVG as a picture. The computer's own Chrome opens the bare page and asks it for what its Export menu gives a person
// (window.openRenderFile in viewer/dash.js, viewer/code.js and viewer/motion.js), so the two never differ. No dependencies.
//
//   openPageFile({store, browser, origin, hold}) -> {make(id, as, {params, of}) -> {body, type, name}}
//   as: html, pdf, png (a dashboard); svg, png (a Mermaid diagram or an SVG); stl, 3mf, step, png (a 3D part);
//       mp4, mov, gif, zip (an animation; zip: its frames as PNGs with a clear background), and speech: where somebody speaks in one of its sounds (of), as JSON

import fs, { exportsDir } from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { openCdp } from "./cdp.mjs";
import { launchArgs, logBrowserFailure, sweep } from "./thumbs.mjs";
import { readCodeMeta } from "./code-files.mjs";

const ARGS = ["--headless", "--disable-gpu", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--disable-background-networking", "--disable-sync", "--use-mock-keychain"];
const MIME = { html: "text/html; charset=utf-8", pdf: "application/pdf", svg: "image/svg+xml", png: "image/png", stl: "model/stl", "3mf": "model/3mf", step: "model/step", mp4: "video/mp4", mov: "video/quicktime", gif: "image/gif", zip: "application/zip", speech: "application/json" };
const MOST_MS = 80000, FILM_MS = 285000;      // a film is drawn frame by frame: minutes, when it is long; who asks waits five at most
const FILMS = new Set(["mp4", "mov", "gif", "zip"]), SLICE = 6 << 20;

export function openPageFile({ store, browser, origin, hold = async () => [] }) {
  // Where an export's work goes: the person's own folder on a shared server (lib/files.mjs), asked for each time.
  const base = () => exportsDir();
  const last = { film: Promise.resolve(), file: Promise.resolve() };       // one at a time, and a film holds up no other file

  function formats(id) {
    const a = store.get(id);
    if (a.type === "data") return ["html", "pdf", "png"];
    if (a.type === "motion") return [...FILMS, "speech"];
    if (a.type !== "code") return [];
    return { mermaid: ["svg", "png"], svg: ["png"], part: ["stl", "3mf", "step", "png"] }[readCodeMeta(store.rootOf(id)).kind] || [];
  }

  function make(id, as, { params = null, of = null } = {}) {
    const a = store.get(id), has = formats(id);
    if (!has.includes(as)) throw new StoreError(400, has.length ? `format is ${has.join(" or ")}` : "this kind of render is only saved as its own file");
    if (!browser) throw new StoreError(501, `${as} needs Google Chrome or Chromium on the computer that runs OpenRender`);
    const lane = FILMS.has(as) ? "film" : "file", mine = last[lane].then(() => run(a, as, params, of));
    last[lane] = mine.catch(() => {});
    return mine;
  }

  // first: a browser that ended by itself right after its start is started once more. On a Mac that happens when the
  // person's own Chrome opens or closes at that moment (it links a second copy of the app, and takes it away again).
  async function run(a, as, params, of, first = true) {
    fs.mkdirSync(base(), { recursive: true });
    const dir = fs.mkdtempSync(path.join(base(), "f-")), profile = path.join(dir, "profile");
    const most = FILMS.has(as) ? FILM_MS : MOST_MS;
    let b = null, said = "", timer;
    const since = Date.now();
    try {
      // A dashboard's frame stays in the page's own process, so the PDF holds it; a code render's own code never does.
      b = openCdp(browser, launchArgs([...ARGS, ...(a.type === "data" ? ["--disable-features=IsolateSandboxedIframes"] : []), `--user-data-dir=${profile}`], await hold()), { onStderr: (d) => { said = (said + d).slice(-4000); } });
      let left = [], rate = "";       // rate: a frames' .zip says how many there are to a second in its name
      const work = async () => {
        const { sessionId } = await b.page(1280, 900, 1);
        const ask = async (expression) => {
          const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
          return r.result?.value;
        };
        await b.load(sessionId, `${origin()}/a/${encodeURIComponent(a.id)}?embed=1${params ? `&params=${encodeURIComponent(JSON.stringify(params))}` : ""}`, { timeout: 30000, settle: 0 });
        const until = a.type === "data" || a.type === "motion" ? "window.openRenderFile" : "window.openRenderFile && window.openRenderDrawn";
        let there = false;
        for (const end = Date.now() + 25000; !there && Date.now() < end;) { there = await ask(`!!(${until})`); if (!there) await new Promise((r) => setTimeout(r, 80)); }
        if (!there) throw new StoreError(504, "the page didn't load in 25 seconds; try again");
        const r = await ask(`window.openRenderFile(${JSON.stringify(as)}${of == null ? "" : `, ${JSON.stringify(of)}`})`);
        if (!r || r.error) throw new StoreError(422, `${as} couldn't be made: ${r?.error || "the page gave no answer"}`);
        left = r.left || [];
        if (/^[\d.]+$/.test(r.fps || "")) rate = ` ${r.fps} fps`;
        if (r.print) return Buffer.from((await b.send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true }, sessionId)).data, "base64");
        // A film is taken over in pieces: one answer can't hold it.
        if (r.size) { const all = []; for (let i = 0; i < r.size; i += SLICE) all.push(Buffer.from(await ask(`window.openRenderSlice(${i}, ${i + SLICE})`), "base64")); return Buffer.concat(all); }
        return r.data ? Buffer.from(r.data, "base64") : Buffer.from(String(r.text ?? ""));
      };
      const body = await Promise.race([work(), new Promise((_, no) => { timer = setTimeout(() => no(FILMS.has(as) ? new StoreError(504, `the ${as} wasn't done in five minutes. Export on the animation's page has no such limit, and makes one scene at a time too`) : new Error(`no ${as} after ${most / 1000} s`)), most); })]);
      if (!body.length) throw new Error(`an empty ${as}`);
      return { body, left, type: MIME[as], name: `${a.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "").toWellFormed().match(/^.{0,80}/su)[0] || "render"}${rate}.${as}` };
    } catch (e) {
      if (e instanceof StoreError) throw e;
      logBrowserFailure(`a ${as}`, said, e.message);
      if (!first || !b?.ended || Date.now() - since > 10000) throw new StoreError(500, `the browser did not make the ${as}; try again`);
    } finally {
      clearTimeout(timer);
      b?.close();
      sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
    return run(a, as, params, of, false);
  }

  return { make, formats };
}
