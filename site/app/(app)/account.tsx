import { io } from "next/cache";
import { getUser } from "@/lib/supabase/server";
import { whoOf } from "@/lib/supabase/who.mjs";
import { KeepCopies } from "./keep-copies";

// The avatar and its menu: who's signed in, and Sign out. No script: a <details> opens it.
export async function Account() {
  await io();
  const user = await getUser();
  if (!user) return <a href="/signin" className="btn btn-sm btn-ghost">Sign in</a>;
  const email = user.email || "";
  // Their photo from Google or GitHub, else the first letter of their name.
  const initial = ([...(user.name || email).trim()][0] || "?").toUpperCase();
  const face = user.avatar ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" /> : initial;
  return (
    <details className="app-account">
      <KeepCopies who={whoOf(user.id)} />
      <summary className="app-avatar" aria-label={`Account: ${user.name !== email ? `${user.name}, ` : ""}${email}`}>{face}</summary>
      <div className="app-menu" role="menu">
        <div className="app-menu-head">
          <span className="app-avatar app-avatar-lg" aria-hidden="true">{face}</span>
          <span className="app-menu-who">
            {user.name !== email && <span className="app-menu-name">{user.name}</span>}
            <span className="app-menu-email">{email}</span>
          </span>
        </div>
        <a href="/renders" className="app-menu-item" role="menuitem">Your renders</a>
        <p className="app-menu-label">Your data</p>
        <a href="/account/delete" className="app-menu-item" role="menuitem">Delete account</a>
        <form action="/api/auth/signout" method="post" className="app-menu-foot">
          <button type="submit" className="app-menu-item" role="menuitem">Sign out</button>
        </form>
      </div>
    </details>
  );
}
