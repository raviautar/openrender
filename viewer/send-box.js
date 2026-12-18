// The send arrow of a comment, reply or chat box, the same on a phone and a computer.
//
// The arrow looks grey while the box is empty, but it is never a disabled button: a disabled button swallows the
// tap, and a phone keyboard (Android's above all) can hold the last word in a composition the page only hears about
// late. So the arrow's look follows every way text arrives, and a tap reads the box itself and posts what's there.
// Pressing the arrow keeps the caret, and the phone keyboard, in the box, so nothing moves under the finger, and a
// word still being composed is finished before it's read. The keyboard's Enter key shows as Send.
//
// sendBox(ta, send, post) -> {sync, busy(on)}: post() reads ta.value itself and does the posting.

export function sendBox(ta, send, post) {
  ta.setAttribute("enterkeyhint", "send");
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
