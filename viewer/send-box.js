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
// sendBox(ta, send, post) -> {sync, busy(on)}: post() reads ta.value itself and does the posting.
// sendsOnEnter(e): whether this keydown in a send box should post.

const touchOnly = () => typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
export function sendsOnEnter(e) {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return false;
  if (e.metaKey || e.ctrlKey) return true;
  return !e.shiftKey && !e.altKey && !touchOnly();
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
    busy(on) { send.classList.toggle("busy", !!on); send.setAttribute("aria-busy", String(!!on)); },
  };
}
