// Where to send someone after signing in (?next=): only ever a path on this site. One check for the server's routes,
// the sign-in card and the script in every page's head (app/layout.tsx puts this function's own text there), so they
// can't disagree. Plain JavaScript on purpose: it names nothing outside itself.
//
// A URL parser drops tabs and line breaks anywhere and reads a backslash as a slash, so "/\t/evil.com" and "/\\evil.com"
// leave the site: any control character or backslash is refused, and what's left must still resolve to this site.
export function safeNext(v, fallback) {
  var back = fallback === undefined ? "/renders" : fallback;
  var s = typeof v === "string" ? v.trim() : "";
  if (s.charAt(0) !== "/" || s.charAt(1) === "/" || s.length > 500) return back;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 32 || c === 92 || (c > 126 && c < 160)) return back;
  }
  try {
    var u = new URL(s, "http://x.invalid");
    if (u.origin !== "http://x.invalid" || u.pathname.slice(0, 2) === "//") return back;
    // A render's page, never one of its files: those are someone's own HTML, and an address can come from a stranger.
    var parts = decodeURIComponent(u.pathname).split("/").filter(Boolean);
    if ((parts[0] === "a" && parts.length > 2) || parts[0] === "api" || parts[0] === "_blob") return back;
  } catch (e) {
    return back;
  }
  return s;
}
