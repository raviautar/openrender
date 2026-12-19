import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { TRASH_DAYS } from "@/lib/trash-days.mjs";
import { TrashList, type Trashed } from "./trash-list";

export const metadata: Metadata = { title: "Trash" };

async function List() {
  await io();
  const { supabase, user } = await personAndClient();
  if (!user) {
    return (
      <div className="app-empty">
        <p className="app-empty-title">You&apos;re signed out</p>
        <p className="app-empty-help"><a href="/signin?next=/trash" className="app-side-link">Sign in</a> to see the Trash.</p>
      </div>
    );
  }
  const items = (await theHost().trashed(supabase, user)) as Trashed[];
  return <TrashList initial={items} />;
}

export default function TrashPage() {
  return (
    <main className="app-main">
      <h1 className="app-trash-h">Trash</h1>
      <p className="app-trash-lede">Deleted renders wait here for {TRASH_DAYS} days, then they&apos;re deleted for good. Restore one and it&apos;s back in Your renders, just as it was.</p>
      <Suspense fallback={<ul className="app-list" aria-busy="true" aria-label="Loading the Trash">{[0, 1].map((i) => <li key={i} className="app-row"><span className="app-skel app-skel-row" /></li>)}</ul>}>
        <List />
      </Suspense>
    </main>
  );
}
