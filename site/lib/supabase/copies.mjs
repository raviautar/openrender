// What a person copied in a render (a slide, boards, an element, its look, a motion) waits in the browser to be pasted
// in another render. It is theirs: it goes when they sign out (the sign-in card, AuthForm) and when a page sees another
// person signed in on that browser (a render's page: host.mjs; the signed-in area: account.tsx). The sign-in method last
// used stays, as the card says it.
//
//   keepCopiesFor(who)  in the browser: who is whoOf(the person's id) (who.mjs), "" when signed out
//   copiesScript(who)   the same as a script for a page's head
//
// No imports and nothing from outside the function: it is also sent as its own text.

export function keepCopiesFor(who) {
  try {
    if (who && localStorage.getItem("or-who") === who) return;
    for (const k of ["oa-clip", "oa-element-clip", "oa-element-props", "oa-motion-clip", "oa-slide-clip", "oa-board-clip"]) localStorage.removeItem(k);
    sessionStorage.removeItem("oa-copied");
    if (who) localStorage.setItem("or-who", who);
    else localStorage.removeItem("or-who");
  } catch {}
}

export const copiesScript = (who) => `(${keepCopiesFor})(${JSON.stringify(String(who || "").replace(/[^\w-]/g, ""))});`;
