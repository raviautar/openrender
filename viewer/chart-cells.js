// The cells of a chart's own table of numbers (a slide's, a doc's). A click or a tap that goes to a cell picks all it
// holds, as in a sheet: what is typed takes its place (7 on 21 made 721). A second one in it puts the caret.
export function picksWhole(el) {
  let came = null;
  el.addEventListener("focusin", (e) => { came = e.target.matches("input[data-r]") ? e.target : null; });
  el.addEventListener("input", () => { came = null; });
  el.addEventListener("click", (e) => {
    if (came && e.target === came && came.selectionStart === came.selectionEnd) came.select();
    came = null;
  });
}
