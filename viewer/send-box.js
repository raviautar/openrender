// The send arrow of a comment, reply or chat box, the same on a phone and a computer.
//
// The arrow looks grey while the box is empty, but it is never a disabled button: a disabled button swallows the
// tap, and a phone keyboard (Android's above all) can hold the last word in a composition the page only hears about
// late. So the arrow's look follows every way text arrives, and a tap reads the box itself and posts what's there.
// Pressing the arrow keeps the caret, and the phone keyboard, in the box, so nothing moves under the finger, and a
// word still being composed is finished before it's read.
//
// Enter sends on a computer (Shift+Enter makes a new line). On a touch screen Enter makes a new line, as in a
// phone's messages app, and the arrow sends: a thumb hits the big Enter key by accident, and a long comment needs
// lines. Cmd or Ctrl+Enter sends everywhere (an iPad with a keyboard).
//
// sendBox(ta, send, post) -> {sync, busy(on), composed()}: post() reads ta.value itself and does the posting;
//   composed() resolves once no word is being composed in the box, when its value can be set.
// sendsOnEnter(e): whether this keydown in a send box should post.
// leftOver(sent, now): what stays in the box once it was posted, so words typed while it was sending aren't wiped.

const touchOnly = () => typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
export function sendsOnEnter(e) {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return false;
  if (e.metaKey || e.ctrlKey) return true;
  return !e.shiftKey && !e.altKey && !touchOnly();
}

// What a box holds once `sent` was posted: what was typed after it. Words changed inside what was sent stay whole.
export function leftOver(sent, now) {
  if (now.startsWith(sent)) return now.slice(sent.length).replace(/^\s+/, "");
  return now.trim() === sent.trim() ? "" : now;
}

export function sendBox(ta, send, post) {
  ta.setAttribute("enterkeyhint", touchOnly() ? "enter" : "send");
  send.disabled = false;
  let composing = false;
  const sync = () => {
    const empty = !ta.value.trim();
    send.classList.toggle("empty", empty);
    send.setAttribute("aria-disabled", String(empty));
  };
  for (const type of ["input", "keyup", "change", "focus", "compositionupdate"]) ta.addEventListener(type, sync);
  ta.addEventListener("compositionstart", () => { composing = true; });
  ta.addEventListener("compositionend", () => { composing = false; sync(); });
  for (const type of ["paste", "cut", "drop"]) ta.addEventListener(type, () => setTimeout(sync));
  send.addEventListener("mousedown", (e) => e.preventDefault());
  send.addEventListener("pointerdown", sync);
  send.addEventListener("click", () => {
    // Blurring ends the keyboard's composition, so the last word is in the value; focus comes straight back.
    if (composing && document.activeElement === ta) { ta.blur(); ta.focus({ preventScroll: true }); composing = false; }
    sync();
    if (!ta.value.trim()) { ta.focus({ preventScroll: true }); return; }
    post();
  });
  sync();
  return {
    sync,
    composed: () => (composing && ta.isConnected
      // (Ten seconds at most: a box taken off the page mid-word may never say its composition ended.)
      ? new Promise((done) => { setTimeout(done, 10000); for (const t of ["compositionend", "blur"]) ta.addEventListener(t, () => setTimeout(done), { once: true }); })
      : Promise.resolve()),
    busy(on) { send.classList.toggle("busy", !!on); send.setAttribute("aria-busy", String(!!on)); },
  };
}
