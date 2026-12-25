// OpenRender motion: your voice, your camera or your screen recorded straight into the animation. The browser asks for each
// (and only when you pick it here); nothing is kept before Stop, and nothing leaves this OpenRender.
//   Voice   talked over the animation while it plays from where you are, without its own sound: a sound that starts there
//   Camera  the same with your picture: a video in a corner, over every scene; you see yourself there from the start
//   Screen  what you do in a window, a tab or the whole screen: a scene of its own, where the strip says
//   Paused, the picture and the recording stand still together.
//
//   createRecorder({before, stage, put}) -> {items(): the Add menu's rows, on(), rolling(), held(), hold(), stop()}
//     rolling(): a recording is under way, paused (held()) or not; hold(): pauses it, or goes on
//     before: the element it stands above
//     stage: {time(), total(), play(), pause(), seek(t), size(), paper: the element the picture is in, voice(): a voice
//             recorded earlier plays from here, places(): where a screen can go (motion-edit.js screenPlaces),
//             locked(yes): while it records, nothing else of the page moves the time}         play() without sound
//     put({kind, file, at, seconds, corner, place}) -> a promise             kind: "voice" | "camera" | "screen"
//   wavFrom(blob, Offline)

import { esc, icon, store, toast } from "./ui.js";
import { whyNot, typeFor, cameraSpot, CORNERS } from "./motion-edit.js";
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
  let el = null, kind = "", stream = null, rec = null, meter = null, timer = 0, state = "", voice = true, startAt = 0, began = 0, ran = 0, held = false, parts = [], turn = 0;
  let you = null, corner = "", place = "", there = false;
  const on = () => !!el, rolling = () => state === "recording", lasted = () => (ran + (held ? 0 : performance.now() - began)) / 1000;
  const items = () => [{ label: "Record", icon: "record", items: [
    { label: "Your voice…", icon: "mic", desc: "Talk while it plays", onSelect: () => open("voice") },
    { label: "Your camera…", icon: "video", desc: "In a corner, over every scene", onSelect: () => open("camera") },
    ...(navigator.mediaDevices?.getDisplayMedia ? [{ label: "Your screen…", icon: "monitor", desc: "As a scene of its own", onSelect: () => open("screen") }] : []),
  ] }];
  const $ = (q) => el?.querySelector(q);

  async function open(what) {
    if (HOLDS.includes(state)) { el.focus({ preventScroll: true }); return; }      // what is recorded stays until it is in, or thrown away
    if (el) close();
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { toast(globalThis.isSecureContext === false ? "A browser records only on this computer itself or over https" : "This browser can't record", { error: true, ms: 6000 }); return; }
    kind = what; state = "asking"; const me = ++turn;
    stage.pause();
    there = kind !== "screen" && stage.voice();
    voice = !(kind === "camera" && there);         // the words are there already: only the picture, unless ticked
    corner = CORNERS.some(([c]) => c === store("oa-motion-corner")) ? store("oa-motion-corner") : CORNERS[0][0];
    place = kind === "screen" ? stage.places()[0].value : "";
    el = document.createElement("section");
    el.className = "mo-rec";
    el.tabIndex = -1;
    el.setAttribute("aria-label", `Record ${NAMES[kind].toLowerCase()}`);
    clearInterval(timer); timer = setInterval(tick, 200);
    addEventListener("beforeunload", leaving);
    before.before(el);
    el.addEventListener("click", (e) => ({ go, hold, stop: () => stop(), close }[e.target.closest("[data-do]")?.dataset.do])?.());
    el.addEventListener("change", (e) => { if (e.target.name === "voice") { voice = e.target.checked; if (kind === "camera") listen(me); } if (e.target.name === "corner") { corner = e.target.value; store("oa-motion-corner", corner); stand(); } if (e.target.name === "place") place = e.target.value; });
    // Its own keys: Space pauses, Escape leaves it, or stops a recording and keeps it; the page's don't reach under it.
    el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === " " && e.target === el) { e.preventDefault(); hold(); } if (e.key === "Escape") { e.preventDefault(); if (state === "recording") stop(); else if (!HOLDS.includes(state)) close(); } });
    render();
    if (kind !== "screen") await listen(me);
    if (me === turn) $("[data-do=go]")?.focus();
  }
  function tick() {
    const from = $(".mo-rec-from"), t = $(".mo-rec-time"), s = rolling() ? lasted() : 0;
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
    began = performance.now(); ran = 0; held = false; state = "recording";
    stage.locked(true);
    if (kind !== "screen") stage.play();
    render();
    level(stream);
    $("[data-do=hold]")?.focus();
  }
  // Paused, both stand still, so what is said keeps to the picture it is said over.
  function hold() {
    if (!rolling() || !rec || rec.state === "inactive") return;
    if (held) { rec.resume(); began = performance.now(); held = false; if (kind !== "screen" && stage.time() < stage.total() - 0.1) stage.play(); }
    else { rec.pause(); ran += performance.now() - began; held = true; stage.pause(); }
    const mine = el.contains(document.activeElement);
    render();
    tick();
    if (mine) $("[data-do=hold]")?.focus();
  }
  // You, where you will stand: in the picture itself, at the size and in the corner the video gets.
  function stand() {
    if (kind !== "camera" || !stream || !["asking", "ready", "counting", "recording"].includes(state)) { you?.remove(); you = null; return; }
    if (!you) { you = Object.assign(document.createElement("video"), { className: "mo-rec-you", autoplay: true, muted: true, playsInline: true }); you.setAttribute("aria-label", "You, as the camera sees you"); stage.paper.append(you); }
    if (you.srcObject !== stream) you.srcObject = stream;
    const [W, H] = stage.size(), s = cameraSpot([W, H], corner), pc = (v, of) => `${(v / of) * 100}%`;
    Object.assign(you.style, { width: pc(s.d, W), height: pc(s.d, H), left: pc(/right/.test(s.anchor) ? s.x - s.d : s.x, W), top: pc(/bottom/.test(s.anchor) ? s.y - s.d : s.y, H) });
  }
  function stop() {
    if (state !== "recording") return;
    if (!held) { ran += performance.now() - began; held = true; }
    state = "saving"; stage.pause(); stage.locked(false);
    render();
    try { rec.stop(); } catch { done(turn); }
  }
  async function done(me) {
    if (me !== turn) return;
    if (state === "recording") { if (!held) { ran += performance.now() - began; held = true; } state = "saving"; stage.pause(); stage.locked(false); render(); }       // the microphone was unplugged
    const seconds = lasted(), blob = new Blob(parts, { type: rec?.mimeType || parts[0]?.type || "" }), what = { kind, at: startAt, seconds, corner, place };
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
    stage.locked(false);
    turn++; state = ""; held = false; ran = 0; you?.remove(); you = null; clearInterval(timer); removeEventListener("beforeunload", leaving);
    if (rec && rec.state !== "inactive") { rec.onstop = null; try { rec.stop(); } catch {} }
    rec = null; meter?.close(); meter = null; mixer?.close().catch(() => {}); mixer = null;
    free(stream); for (const s of stream?.also || []) free(s); stream = null; parts = []; kept = null; retry = null;
    el?.remove(); el = null;
  }

  function render(count = 0, wrong = "") {
    if (!el) return;
    const inside = el.contains(document.activeElement);
    el.dataset.state = state;
    el.classList.toggle("held", rolling() && held);
    stand();
    const from = `<b class="mo-rec-from">${said(stage.time())}</b>`, btn = (id, label, cls = "", more = "") => `<button type="button" class="btn ${cls}" data-do="${id}" ${more}>${label}</button>`;
    const choose = (name, label, list, v) => (list.length > 1 ? `<select name="${name}" aria-label="${label}">${list.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>` : esc(list[0][1]));
    const about = { voice: () => `It plays from ${from} while you talk, without its own sound.${there ? " Your voice is there already: afterwards you can keep both or only the new one." : ""}`, camera: () => `It plays from ${from} while you talk. You stand over every scene, where you see yourself now:`, screen: () => `Your browser asks what to share. It becomes a scene of its own, ${choose("place", "Where it goes", stage.places().map((p) => [p.value, p.label]), place)}. To stop, come back to this page.` }[kind];
    const box = `<label class="mo-rec-voice"><input type="checkbox" name="voice" ${voice ? "checked" : ""}> With your voice${kind === "camera" && there ? " (there is one here already)" : ""}</label>`;
    const meterBox = `<span class="mo-rec-hears" title="How loud your microphone hears you">${icon("mic", 14)}<span class="mo-rec-level"><i></i></span></span>`;
    el.innerHTML = `<div class="mo-rec-main">${
      state === "counting" ? `<strong class="mo-rec-count" role="status">${count}</strong><span>Recording starts</span>`
        : rolling() ? `<i class="mo-rec-dot" aria-hidden="true"></i><strong class="mo-rec-time">${said(lasted())}</strong><span class="mo-rec-say" role="status">${held ? "Paused" : "Recording"}</span>${stream?.getAudioTracks().length ? meterBox : ""}`
          : state === "saving" ? `<span role="status">Putting it in…</span>`
            : state === "kept" ? `<span role="alert">It couldn't be put in: ${esc(wrong)}. The recording is still here.</span>`
              : `<strong>${NAMES[kind]}</strong><span class="mo-rec-say">${about()} ${kind === "camera" ? `${choose("corner", "Corner", CORNERS, corner)} ` : ""}At most ${LONGEST[kind] / 60} minutes.</span>${kind === "screen" ? box : `${state === "asking" ? "<span role=\"status\">Waiting for your browser…</span>" : stream?.getAudioTracks().length ? meterBox : ""}${kind === "camera" ? box : ""}`}`
    }</div><div class="mo-rec-do">${rolling() ? `${btn("hold", held ? "Go on" : "Pause")}${btn("stop", `<i class="mo-rec-square"></i>Stop`, "primary", 'title="Stop and put it in (Esc)"')}` : state === "saving" ? "" : state === "kept" ? `${btn("close", "Throw it away")}${btn("keep", "Save as a file")}${btn("again", "Try again", "primary")}` : `${btn("close", "Cancel")}${state === "counting" ? "" : `<button type="button" class="btn primary" data-do="go" ${state === "asking" && kind !== "screen" ? "disabled" : ""}><i class="mo-rec-dot"></i>Record</button>`}`}</div>`;
    if (inside && !el.contains(document.activeElement)) el.focus({ preventScroll: true });       // its keys stay its own
    if (state === "kept") {
      $("[data-do=keep]").onclick = () => { const a = document.createElement("a"), url = URL.createObjectURL(kept); a.href = url; a.download = kept.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
      $("[data-do=again]").onclick = async () => { const me = turn; try { await retry(); if (me === turn) close(); } catch (e) { if (me === turn) toast(e.message, { error: true, ms: 6000 }); } };
    }
  }
  return { items, open, on, rolling, held: () => held, hold, stop, close };
}
