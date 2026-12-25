// OpenRender motion: your voice, your camera or your screen recorded straight into the animation. The browser asks for each
// (and only when you pick it here); nothing is kept before Stop, and nothing leaves this OpenRender.
//   Voice   talked over the animation while it plays from where you are, without its own sound: a sound that starts there
//   Camera  the same with your picture: a video in the corner, over every scene
//   Screen  what you do in a window, a tab or the whole screen: a scene of its own after the one you are in
//
//   createRecorder({before, stage, put}) -> {items(): the Add menu's rows, on(), stop()}
//     before: the element it stands above; stage: {time(), total(), play(), pause(), seek(t)}      play() without sound
//     put({kind, file, at, seconds}) -> a promise             kind: "voice" | "camera" | "screen"
//   wavFrom(blob, Offline)

import { esc, icon, toast } from "./ui.js";
import { whyNot, typeFor } from "./motion-edit.js";
import { wavOf } from "./zip-out.js";

export const LONGEST = { voice: 300, camera: 120, screen: 120 };        // seconds; a video of two minutes stays under 50 MB
const BITS = 2800000;
const NAMES = { voice: "Your voice", camera: "Your camera", screen: "Your screen" };

// A voice as a .wav: every browser reads it, and its length is in it (a browser's own recording has none).
export async function wavFrom(blob, Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext) {
  const b = await new Offline(1, 2, 48000).decodeAudioData(await blob.arrayBuffer());
  return { bytes: wavOf({ numberOfChannels: 1, length: b.length, sampleRate: b.sampleRate, getChannelData: () => b.getChannelData(0) }), seconds: b.duration };
}

const said = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const HOLDS = ["recording", "saving", "kept"];
export function createRecorder({ before, stage, put }) {
  let el = null, kind = "", stream = null, rec = null, meter = null, timer = 0, state = "", voice = true, startAt = 0, began = 0, parts = [], turn = 0;
  const on = () => !!el;
  const items = () => [{ label: "Record", icon: "record", items: [
    { label: "Your voice…", icon: "mic", desc: "Talk while it plays", onSelect: () => open("voice") },
    { label: "Your camera…", icon: "video", desc: "In the corner, over every scene", onSelect: () => open("camera") },
    ...(navigator.mediaDevices?.getDisplayMedia ? [{ label: "Your screen…", icon: "monitor", desc: "As a scene of its own", onSelect: () => open("screen") }] : []),
  ] }];
  const $ = (q) => el?.querySelector(q);

  async function open(what) {
    if (HOLDS.includes(state)) { el.focus({ preventScroll: true }); return; }      // what is recorded stays until it is in, or thrown away
    if (el) close();
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { toast(globalThis.isSecureContext === false ? "A browser records only on this computer itself or over https" : "This browser can't record", { error: true, ms: 6000 }); return; }
    kind = what; state = "asking"; const me = ++turn;
    stage.pause();
    el = document.createElement("section");
    el.className = "mo-rec";
    el.tabIndex = -1;
    el.setAttribute("aria-label", `Record ${NAMES[kind].toLowerCase()}`);
    clearInterval(timer); timer = setInterval(tick, 200);
    addEventListener("beforeunload", leaving);
    before.before(el);
    el.addEventListener("click", (e) => ({ go, stop: () => stop(), close }[e.target.closest("[data-do]")?.dataset.do])?.());
    el.addEventListener("change", (e) => { if (e.target.name === "voice") { voice = e.target.checked; if (kind === "camera") listen(me); } });
    // Its own keys: Escape leaves it, or stops a recording; the page's (Space, arrows) don't reach under it.
    el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); if (state === "recording") stop(); else if (!HOLDS.includes(state)) close(); } });
    render();
    if (kind !== "screen") await listen(me);
    if (me === turn) $("[data-do=go]")?.focus();
  }
  function tick() {
    const from = $(".mo-rec-from"), t = $(".mo-rec-time"), s = (performance.now() - began) / 1000;
    if (from) from.textContent = said(stage.time());         // the time can be moved until it starts
    if (t) t.textContent = said(s);
    if (state === "recording" && s >= LONGEST[kind]) stop();
  }
  // What was said and isn't in the animation yet would be gone with the page: the browser asks first.
  const leaving = (e) => { if (HOLDS.includes(state)) e.preventDefault(); };
  // The microphone, or the camera with it, before the recording: a person sees that it hears them.
  async function listen(me) {
    let s = null;
    try { s = await navigator.mediaDevices.getUserMedia(kind === "voice" ? { audio: SOUND } : { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, ...(voice ? { audio: SOUND } : {}) }); }
    catch (e) { if (me !== turn) return; const why = whyNot(e, kind); close(); toast(why, { error: true, ms: 8000 }); return; }
    if (me !== turn || !el) { free(s); return; }
    free(stream); stream = s; state = "ready";
    render();
    level(s);
  }
  const SOUND = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const free = (s) => { for (const t of s?.getTracks() || []) t.stop(); };

  function level(s) {
    meter?.close(); meter = null;
    const bar = $(".mo-rec-level i");
    if (!bar || !s.getAudioTracks().length) return;
    const c = new (globalThis.AudioContext || globalThis.webkitAudioContext)(), a = c.createAnalyser(), buf = new Float32Array(1024);
    a.fftSize = 1024;
    c.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(a);
    let live = true;
    const step = () => { if (!live) return; a.getFloatTimeDomainData(buf); let top = 0; for (const v of buf) top = Math.max(top, Math.abs(v)); const b = $(".mo-rec-level i"); if (b) b.style.width = `${Math.round(Math.min(1, Math.sqrt(top)) * 100)}%`; requestAnimationFrame(step); };
    step();
    meter = { close() { live = false; c.close().catch(() => {}); } };
  }

  async function go() {
    if (state !== "ready" && !(kind === "screen" && state === "asking")) return;
    const me = turn;
    if (kind === "screen") {
      let s = null, mic = null;
      try { s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true }); }
      catch (e) { const why = whyNot(e, kind); if (why) toast(why, { error: true, ms: 8000 }); return; }      // the browser's window closed: still here
      if (voice) { try { mic = await navigator.mediaDevices.getUserMedia({ audio: SOUND }); } catch (e) { if (me === turn) toast(`${whyNot(e, "voice")}. Recording goes on without your voice`, { ms: 8000 }); } }
      if (me !== turn || !el) { free(s); free(mic); return; }
      stream = together(s, mic);
      s.getVideoTracks()[0]?.addEventListener("ended", () => stop());       // the browser's own Stop sharing
      return begin();
    }
    state = "counting";
    startAt = stage.time() >= stage.total() - 0.05 ? 0 : stage.time();
    stage.seek(startAt);
    for (let n = 3; n > 0; n--) { render(n); await new Promise((r) => setTimeout(r, 800)); if (me !== turn || state !== "counting") return; }
    begin();
  }
  // The sound of what is shared and the voice as one track: a recorder takes the first alone.
  let mixer = null;
  function together(s, mic) {
    const sounds = [s, mic].filter((x) => x?.getAudioTracks().length);
    if (!mic || sounds.length < 2) return new MediaStream([...s.getVideoTracks(), ...(sounds[0]?.getAudioTracks() || [])]);
    mixer = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    const out = mixer.createMediaStreamDestination();
    for (const x of sounds) mixer.createMediaStreamSource(new MediaStream(x.getAudioTracks())).connect(out);
    const all = new MediaStream([...s.getVideoTracks(), ...out.stream.getAudioTracks()]);
    all.also = [s, mic];
    return all;
  }
  function begin() {
    const type = typeFor(kind, (t) => MediaRecorder.isTypeSupported(t)), me = turn;
    parts = [];
    try { rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), ...(kind === "voice" ? { audioBitsPerSecond: 160000 } : { videoBitsPerSecond: BITS, audioBitsPerSecond: 128000 }) }); } catch (e) { close(); toast(whyNot(e, kind), { error: true, ms: 8000 }); return; }
    rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
    rec.onstop = () => done(me);
    rec.onerror = () => stop();
    rec.start(1000);
    began = performance.now(); state = "recording";
    if (kind !== "screen") stage.play();
    render();
    level(stream);
    $("[data-do=stop]")?.focus();
  }
  function stop() {
    if (state !== "recording") return;
    state = "saving"; stage.pause();
    render();
    try { rec.stop(); } catch { done(turn); }
  }
  async function done(me) {
    if (me !== turn) return;
    if (state === "recording") { state = "saving"; stage.pause(); render(); }       // the microphone was unplugged
    const seconds = (performance.now() - began) / 1000, blob = new Blob(parts, { type: rec?.mimeType || parts[0]?.type || "" }), what = { kind, at: startAt, seconds };
    try {
      if (!blob.size) throw new Error("Nothing was recorded");
      if (kind === "voice") { const w = await wavFrom(blob); what.file = new File([w.bytes], "Your voice.wav", { type: "audio/wav" }); what.seconds = w.seconds; }
      else what.file = new File([blob], `${NAMES[kind]}.${/mp4/.test(blob.type) ? "mp4" : "webm"}`, { type: blob.type });
      await put(what);
      if (me === turn) close();
    } catch (e) {
      if (me !== turn) return;
      // It is still here: a try more, or a file to keep. What was said isn't said again.
      state = "kept"; kept = what.file || new File([blob], "Your recording.webm", { type: blob.type });
      retry = () => put({ ...what, file: what.file || kept });
      render(0, e.message);
    }
  }
  let kept = null, retry = null;
  function close() {
    if (state === "recording") stage.pause();
    turn++; state = ""; clearInterval(timer); removeEventListener("beforeunload", leaving);
    if (rec && rec.state !== "inactive") { rec.onstop = null; try { rec.stop(); } catch {} }
    rec = null; meter?.close(); meter = null; mixer?.close().catch(() => {}); mixer = null;
    free(stream); for (const s of stream?.also || []) free(s); stream = null; parts = []; kept = null; retry = null;
    el?.remove(); el = null;
  }

  function render(count = 0, wrong = "") {
    if (!el) return;
    const held = el.contains(document.activeElement);
    el.dataset.state = state;
    const from = `<b class="mo-rec-from">${said(stage.time())}</b>`, rolling = state === "recording", btn = (id, label, cls = "") => `<button type="button" class="btn ${cls}" data-do="${id}">${label}</button>`;
    const about = { voice: `It plays from ${from} while you talk, without its own sound.`, camera: `It plays from ${from} while you talk. You stand in the corner, over every scene.`, screen: "Your browser asks what to share. It becomes a scene of its own, as long as you record." }[kind];
    const box = `<label class="mo-rec-voice"><input type="checkbox" name="voice" ${voice ? "checked" : ""}> With your voice</label>`;
    const meterBox = `<span class="mo-rec-level" aria-hidden="true"><i></i></span>`;
    el.innerHTML = `${kind === "camera" && stream ? `<video class="mo-rec-you" autoplay muted playsinline></video>` : ""}<div class="mo-rec-main">${
      state === "counting" ? `<strong class="mo-rec-count" role="status">${count}</strong><span>Recording starts</span>`
        : rolling ? `<i class="mo-rec-dot" aria-hidden="true"></i><strong class="mo-rec-time">0:00</strong><span class="mo-rec-say">Recording</span>${stream?.getAudioTracks().length ? meterBox : ""}`
          : state === "saving" ? `<span role="status">Putting it in…</span>`
            : state === "kept" ? `<span role="alert">It couldn't be put in: ${esc(wrong)}. The recording is still here.</span>`
              : `<strong>${NAMES[kind]}</strong><span class="mo-rec-say">${about} At most ${LONGEST[kind] / 60} minutes.</span>${kind === "screen" ? box : `${state === "asking" ? "<span role=\"status\">Waiting for your browser…</span>" : stream?.getAudioTracks().length ? meterBox : ""}${kind === "camera" ? box : ""}`}`
    }</div><div class="mo-rec-do">${rolling ? btn("stop", `<i class="mo-rec-square"></i>Stop`, "primary") : state === "saving" ? "" : state === "kept" ? `${btn("close", "Throw it away")}${btn("keep", "Save as a file")}${btn("again", "Try again", "primary")}` : `${btn("close", "Cancel")}${state === "counting" ? "" : `<button type="button" class="btn primary" data-do="go" ${state === "asking" && kind !== "screen" ? "disabled" : ""}><i class="mo-rec-dot"></i>Record</button>`}`}</div>`;
    if (held && !el.contains(document.activeElement)) el.focus({ preventScroll: true });       // its keys stay its own
    const v = $(".mo-rec-you"); if (v) v.srcObject = stream;
    if (state === "kept") {
      $("[data-do=keep]").onclick = () => { const a = document.createElement("a"), url = URL.createObjectURL(kept); a.href = url; a.download = kept.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
      $("[data-do=again]").onclick = async () => { const me = turn; try { await retry(); if (me === turn) close(); } catch (e) { if (me === turn) toast(e.message, { error: true, ms: 6000 }); } };
    }
  }
  return { items, open, on, stop, close };
}
