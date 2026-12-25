// OpenRender motion: a recording made on the page and put where the time stands: the person's voice, their camera, or
// their screen. The browser records it (MediaRecorder); nothing is sent anywhere but to OpenRender, as a file of the
// animation. For a voice and a camera the animation plays along without its sound, so what is said fits what is seen.
//
//   canRecord(kind)   voice | camera | screen: whether this browser can here. Only a page on this computer or over https
//                     is given a microphone.
//   openRecorder({kind, root, from, end, low, play, stop, save, closed}) -> {close}
//     from, end: where the recording goes and where the animation ends, in seconds
//     low: it stands at the bottom, not the top: wherever the captions aren't, which are read out loud
//     play()     plays the animation from there without its sound; stop() stands it still
//     save({file, seconds, skip}) -> a promise; skip: how much of the file came before the animation played
// One recorder at a time. What was recorded is never thrown away: Escape and a pulled plug end it and keep it, and a
// recording that can't be saved can be taken as a file.

import { icon, esc, store } from "./ui.js";

const MOST = 48 << 20;             // a file of an animation is at most 50 MB
const LONGEST = 300;               // seconds, as long as an animation can be
const TYPES = {
  voice: ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"],
  camera: ['video/mp4;codecs="avc1.64002A,mp4a.40.2"', 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"', "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"],
};
const WORDS = {
  voice: { title: "Record your voice", icon: "mic", say: "The animation plays while you speak, without its sound.", file: "Voice" },
  camera: { title: "Record the camera", icon: "video", say: "The animation plays while you record, without its sound.", file: "Camera" },
  screen: { title: "Record the screen", icon: "monitor", say: "Your browser asks what to record: a tab, a window or the whole screen.", file: "Screen" },
};
const typeFor = (kind) => TYPES[kind === "voice" ? "voice" : "camera"].find((t) => MediaRecorder.isTypeSupported(t)) || null;

export function canRecord(kind) {
  const d = navigator.mediaDevices;
  return !!(d && globalThis.MediaRecorder && (kind === "screen" ? d.getDisplayMedia : d.getUserMedia) && typeFor(kind));
}

// Why the browser gave no microphone, camera or screen, in words.
export function whyNot(e, kind) {
  const what = kind === "screen" ? "the screen" : kind === "camera" ? "the camera" : "the microphone", name = e?.name || "";
  if (name === "NotAllowedError" && /system/i.test(e.message || "")) return `This computer doesn't let the browser use ${what}. Allow it in the computer's privacy settings, then try again`;
  if (name === "NotAllowedError") return kind === "screen" ? "Nothing was picked to record" : `The browser doesn't allow ${what} here. Allow it beside the address, then try again`;
  if (name === "NotFoundError" || name === "OverconstrainedError") return `No ${kind === "camera" ? "camera" : "microphone"} was found on this computer`;
  if (name === "NotReadableError") return `Something else on this computer is using ${what}, or it was unplugged`;
  return `That didn't work: ${String(e?.message || e).slice(0, 160)}`;
}

const secs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${Math.floor((s % 1) * 10)}`;

let open = null;
export function openRecorder({ kind, root, from, end, low = false, play, stop, save, closed = () => {} }) {
  open?.close();
  const W = WORDS[kind], box = document.createElement("section"), cam = kind === "camera", screen = kind === "screen";
  let streams = [], ctx = null, meter = null, rec = null, state = "ready", raf = 0, heardAt = 0, openedAt = 0, gone = false, asked = 0;
  box.className = `mo-rec${low ? " low" : ""}`;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", W.title);
  box.innerHTML = `<header>${icon(W.icon, 16)}<b>${W.title}</b><span class="mr-at">from ${secs(from)}</span><button type="button" class="icon-btn" data-r="close" aria-label="Close" data-tip="Close  Esc">${icon("x", 14)}</button></header>
    ${cam ? '<video class="mr-see" muted playsinline aria-label="What the camera sees"></video>' : ""}
    ${screen ? '<label class="mr-mic"><input type="checkbox" checked> With your voice</label>' : ""}
    <div class="mr-level" ${screen ? "hidden" : ""}><i></i></div>
    <p class="mr-say" role="status">${W.say}</p>
    <div class="mr-row"><select aria-label="Microphone" data-r="mic" hidden></select>${cam ? '<select aria-label="Camera" data-r="cam" hidden></select>' : ""}<span></span><button type="button" class="btn primary" data-r="go">${icon("record", 14)}<span>Record</span></button></div>`;
  const $ = (s) => box.querySelector(s), say = $(".mr-say"), go = $('[data-r="go"]'), bar = $(".mr-level i"), micPick = $('[data-r="mic"]'), camPick = $('[data-r="cam"]');
  const tell = (t, bad = false) => { say.textContent = t; say.classList.toggle("bad", bad); };
  const button = (words, ic, primary = true) => { go.innerHTML = `${ic ? icon(ic, 14) : ""}<span>${words}</span>`; go.classList.toggle("primary", primary); go.classList.toggle("stop", ic === "stop"); };
  root.append(box);
  // The stage under it takes presses to select things.
  for (const t of ["pointerdown", "dblclick", "contextmenu", "wheel"]) box.addEventListener(t, (e) => e.stopPropagation());

  // ---------- what is heard and seen

  const letGo = () => { for (const s of streams) for (const t of s.getTracks()) t.stop(); streams = []; };
  const micSet = () => { const id = micPick.value || store("oa-mic"); return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id ? { deviceId: { ideal: id } } : {}) }; };
  async function getReady() {
    const me = ++asked;
    letGo();
    go.disabled = true;
    tell(cam ? "The browser asks for the camera and the microphone" : "The browser asks for the microphone");
    try {
      const id = camPick?.value || (cam && store("oa-cam"));
      const s = await navigator.mediaDevices.getUserMedia({ audio: micSet(), ...(cam ? { video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...(id ? { deviceId: { ideal: id } } : {}) } } : {}) });
      if (gone || me !== asked) { for (const t of s.getTracks()) t.stop(); return; }
      streams = [s];
      if (cam) { const v = $(".mr-see"); v.srcObject = s; v.play().catch(() => {}); }
      listen(s);
      await devices();
      go.disabled = false;
      tell(W.say);
      go.focus({ preventScroll: true });
    } catch (e) {
      if (gone || me !== asked) return;
      state = "refused";
      tell(whyNot(e, kind), true);
      button("Try again", null);
      go.disabled = false;
    }
  }
  // Which one, when there is a choice. It is remembered in this browser.
  async function devices() {
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    for (const [pick, sort] of [[micPick, "audioinput"], [camPick, "videoinput"]]) {
      if (!pick) continue;
      const list = all.filter((d) => d.kind === sort && d.label && !/^(default|communications)$/.test(d.deviceId)), on = streams[0]?.getTracks().find((t) => t.kind === (sort === "audioinput" ? "audio" : "video"))?.getSettings?.().deviceId;
      pick.hidden = list.length < 2;
      pick.innerHTML = list.map((d) => `<option value="${esc(d.deviceId)}"${d.deviceId === on ? " selected" : ""}>${esc(d.label)}</option>`).join("");
    }
  }
  function listen(s) {
    if (!s.getAudioTracks().length) return;
    try {
      ctx ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      ctx.resume?.().catch(() => {});
      meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      ctx.createMediaStreamSource(s).connect(meter);
    } catch { meter = null; }
    openedAt = performance.now(); heardAt = 0;
    cancelAnimationFrame(raf);
    const a = new Float32Array(1024), step = () => {
      if (gone) return;
      raf = requestAnimationFrame(step);
      if (!meter) return;
      meter.getFloatTimeDomainData(a);
      let top = 0;
      for (const v of a) top = Math.max(top, Math.abs(v));
      bar.style.transform = `scaleX(${Math.min(1, Math.sqrt(top) * 1.15).toFixed(3)})`;
      if (top > 0.004) heardAt = performance.now();
      if (state === "ready" && !screen && ctx?.state === "running") {
        const deaf = performance.now() - Math.max(heardAt, openedAt) > 4000;
        if (deaf && !heardAt && say.textContent === W.say) tell("Nothing is heard yet. Is it the right microphone, and is it on?");
        else if (heardAt && /^Nothing is heard/.test(say.textContent)) tell(W.say);
      }
    };
    step();
  }

  // ---------- recording

  async function start() {
    let s = streams[0];
    if (screen) {
      const voice = $(".mr-mic input").checked;
      go.disabled = true;
      try { s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true }); } catch (e) { go.disabled = false; tell(whyNot(e, kind), true); return; }
      if (gone) { for (const t of s.getTracks()) t.stop(); return; }
      streams = [s];
      let mic = null;
      if (voice) { try { mic = await navigator.mediaDevices.getUserMedia({ audio: micSet() }); streams.push(mic); } catch (e) { tell(`${whyNot(e, "voice")}. It records without your voice`, true); } }
      if (gone) return letGo();
      go.disabled = false;
      s = together(s, mic);
    } else {
      const n = await count();
      if (!n || gone) return;
    }
    record(s);
  }
  // One sound track of the two: a recorder takes no more than one.
  function together(s, mic) {
    const heard = [s, mic].filter((x) => x?.getAudioTracks().length);
    if (!heard.length) return new MediaStream(s.getVideoTracks());
    if (heard.length === 1) { $(".mr-level").hidden = false; listen(heard[0]); return new MediaStream([...s.getVideoTracks(), ...heard[0].getAudioTracks()]); }
    ctx ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    ctx.resume?.().catch(() => {});
    const out = ctx.createMediaStreamDestination();
    for (const x of heard) ctx.createMediaStreamSource(new MediaStream(x.getAudioTracks())).connect(out);
    $(".mr-level").hidden = false;
    listen(mic);
    return new MediaStream([...s.getVideoTracks(), ...out.stream.getAudioTracks()]);
  }
  // Three, two, one: time to breathe in. Escape or a press on it stops the count.
  let counting = 0;
  async function count() {
    const me = ++counting, big = document.createElement("div");
    state = "counting";
    button("Cancel", null, false);
    big.className = "mo-count"; big.setAttribute("aria-live", "assertive");
    root.append(big);
    for (const n of [3, 2, 1]) {
      big.textContent = n;
      await new Promise((r) => setTimeout(r, 800));
      if (me !== counting || gone) break;
    }
    big.remove();
    if (me !== counting || gone) return false;
    return true;
  }
  function notYet() { counting++; state = "ready"; button("Record", "record"); tell(W.say); }

  function record(s) {
    const type = typeFor(kind), parts = [], tracks = s.getTracks();
    let size = 0, began = performance.now(), played = null, over = null, clock = 0;
    try { rec = new MediaRecorder(s, { mimeType: type, audioBitsPerSecond: 128000, ...(kind === "voice" ? {} : { videoBitsPerSecond: screen ? 4e6 : 2.5e6 }) }); } catch (e) { state = "refused"; tell(whyNot(e, kind), true); return button("Try again", null); }
    const now = () => (performance.now() - began) / 1000;
    rec.ondataavailable = (e) => { if (!e.data?.size) return; parts.push(e.data); size += e.data.size; if (size > MOST) finish("It stopped by itself: a recording can be at most 48 MB"); };
    rec.onerror = () => finish("The browser stopped recording");
    rec.onstop = () => { clearInterval(clock); keep(new Blob(parts, { type: (rec.mimeType || type).split(";")[0] }), now0(), played == null ? 0 : Math.max(0, played), over); };
    let ended = null;
    const now0 = () => ended ?? now();
    const finish = (why = null) => { if (state !== "recording") return; state = "saving"; ended = now(); over = why; button("Saving…", null, false); go.disabled = true; stop(); try { rec.state === "inactive" ? rec.onstop() : rec.stop(); } catch { rec.onstop(); } };
    rec.finish = finish;
    // The person ends the sharing in the browser's own bar, or a plug is pulled.
    for (const t of tracks) t.addEventListener("ended", () => finish());
    for (const x of streams) for (const t of x.getTracks()) t.addEventListener("ended", () => finish());
    state = "recording";
    box.classList.add("on");
    root.closest("#motion-stage")?.classList.add("recording");
    button("Stop", "stop");
    go.disabled = false;
    go.focus({ preventScroll: true });
    micPick.disabled = true; if (camPick) camPick.disabled = true;
    rec.onstart = () => { if (screen || played != null) return; played = now(); play(); };
    began = performance.now();
    rec.start(1000);
    if (!screen) setTimeout(() => rec.onstart?.(), 250);      // a browser that is slow to say so
    const line = () => {
      const t = now(), past = from + t - (played || 0) - end;
      say.classList.remove("bad");
      say.textContent = `Recording ${secs(t)}${!screen && past > 0.1 ? `, ${secs(past)} past the end` : ""}`;
      if (t >= LONGEST) finish("It stopped by itself: a recording can be at most 5 minutes");
    };
    line();
    clock = setInterval(line, 100);
  }

  // Saved with the animation. When that fails it is still here: to try again, or to take as a file.
  async function keep(blob, seconds, skip, over) {
    letGo();
    box.classList.remove("on");
    root.closest("#motion-stage")?.classList.remove("recording");
    $(".mr-level").hidden = true;
    if (!blob.size || seconds < 0.2) { state = "refused"; tell("Nothing was recorded", true); button("Try again", null); go.disabled = false; return; }
    const ext = /mp4/.test(blob.type) ? (kind === "voice" ? "m4a" : "mp4") : /ogg/.test(blob.type) ? "ogg" : "webm", file = new File([blob], `${W.file}.${ext}`, { type: blob.type });
    const put = async () => {
      state = "saving"; tell("Saving…"); go.disabled = true;
      try { await save({ file, seconds, skip, over }); close(true); } catch (e) {
        state = "unsaved";
        tell(`It couldn't be saved: ${String(e?.message || e).slice(0, 160)}`, true);
        button("Try again", null); go.disabled = false;
        if (!$('[data-r="file"]')) {
          const b = document.createElement("button");
          b.type = "button"; b.className = "btn"; b.dataset.r = "file"; b.textContent = "Download it";
          b.addEventListener("click", () => { const a = document.createElement("a"), url = URL.createObjectURL(file); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); });
          go.before(b);
        }
      }
    };
    retry = put;
    await put();
  }
  let retry = null;

  // ---------- its buttons and keys

  function press() {
    if (state === "ready") return void start();
    if (state === "counting") return notYet();
    if (state === "recording") return rec.finish();
    if (state === "refused") { state = "ready"; box.classList.remove("on"); button("Record", "record"); $(".mr-level").hidden = screen; micPick.disabled = false; if (camPick) camPick.disabled = false; if (screen) return void tell(W.say); return void getReady(); }
    if (state === "unsaved") return void retry();
  }
  go.addEventListener("click", press);
  $('[data-r="close"]').addEventListener("click", () => leave());
  micPick.addEventListener("change", () => { store("oa-mic", micPick.value); getReady(); });
  camPick?.addEventListener("change", () => { store("oa-cam", camPick.value); getReady(); });
  function leave() {
    if (state === "recording") return rec.finish();
    if (state === "counting") return notYet();
    if (state === "saving") return;
    if (state === "unsaved" && !confirmed) { confirmed = true; tell("Close again to leave this recording behind, or download it first", true); return; }
    close();
  }
  let confirmed = false;
  // While it is open Space records and stops and Escape leaves; while it records no other key reaches the animation.
  const keys = (e) => {
    const inSelect = e.target.closest?.("select, input");
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return leave(); }
    if (e.key === " " && !inSelect && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && !go.disabled) press(); return; }
    if (state === "recording" && !box.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  // (a button in it takes Space at keyup as a press of its own)
  const keyup = (e) => { if (e.key === " " && !e.target.closest?.("select, input")) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const leaving = (e) => { if (["recording", "saving", "unsaved"].includes(state)) { e.preventDefault(); e.returnValue = ""; } };
  addEventListener("keydown", keys, true);
  addEventListener("keyup", keyup, true);
  addEventListener("beforeunload", leaving);

  function close(saved = false) {
    if (gone) return;
    gone = true;
    open = null;
    counting++;
    cancelAnimationFrame(raf);
    letGo();
    ctx?.close?.().catch?.(() => {});
    root.querySelector(".mo-count")?.remove();
    root.closest("#motion-stage")?.classList.remove("recording");
    removeEventListener("keydown", keys, true);
    removeEventListener("keyup", keyup, true);
    removeEventListener("beforeunload", leaving);
    box.remove();
    closed(saved);
  }
  if (screen) go.focus({ preventScroll: true }); else getReady();
  return (open = { close: () => leave(), get state() { return state; } });
}
