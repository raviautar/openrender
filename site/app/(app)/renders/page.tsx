import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { personAndClient, theHost } from "@/lib/supabase/hosted";
import { Banner } from "../banner";
import { TRASH_DAYS } from "@/lib/trash-days.mjs";
import { safeNext } from "@/lib/supabase/next-path.mjs";
import { RendersList, type Render } from "./renders-list";

export const metadata: Metadata = { title: "Your renders" };

type Query = Promise<Record<string, string | string[] | undefined>>;

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your renders">
      <div className="app-stats app-skel" />
      <ul className="app-list">
        {[0, 1, 2].map((i) => <li key={i} className="app-row"><span className="app-skel app-skel-row" /></li>)}
      </ul>
    </div>
  );
}

async function List({ searchParams }: { searchParams: Query }) {
  await io();   // request time: the session check and the times below read the clock
  const { supabase, user } = await personAndClient();
  // The proxy sends signed-out people to /signin before they get here; this is the fallback, never a throw.
  if (!user) {
    return (
      <div className="app-empty">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="app-empty-art" src="/art/empty/empty-signed-out.svg" alt="" width={160} height={107} />
        <p className="app-empty-title">You&apos;re signed out</p>
        <p className="app-empty-help"><a href="/signin?next=/renders" className="app-side-link">Sign in</a> and your renders come right back.</p>
      </div>
    );
  }
  const q = await searchParams;
  // Fixed words per code, never text from the URL.
  const error = q.error === "create_failed" ? "That one didn't take. Try again?"
    : q.error === "delete_failed" ? "Hmm, that one wouldn't budge. Try deleting it again."
    : q.error ? "Hmm, that didn't work. Mind trying again?" : null;
  const onward = safeNext(q.next, "");
  const renders = (await theHost().list(supabase, user)) as Render[];
  return (
    <>
      {error && <p className="app-error" role="alert">{error}</p>}
      {q.account === "switched" && <p className="app-note" role="status">That link signed you in as <b>{user.email}</b>, not the account you were in. <a href={onward || "/signout"} className="app-side-link">{onward ? "Carry on" : "Not you? Sign out"}</a>.</p>}
      {q.account === "same" && <p className="app-note" role="status">That link was already used or went stale. You&apos;re still signed in as <b>{user.email}</b>.</p>}
      {q.deleted && <p className="app-note" role="status">In the Trash. It waits there {TRASH_DAYS} days, just in case: <a href="/trash" className="app-side-link">open the Trash</a>.</p>}
      <RendersList initial={renders} now={Date.now()} />
    </>
  );
}

export default function RendersPage({ searchParams }: { searchParams: Query }) {
  return (
    <main className="app-main">
      <Banner
        before="Look at all the stuff you and your agent"
        italic="make."
        body="For your eyes only. Open one to keep tinkering, or start something brand new."
        primary={{ label: "New design", kind: "design" }}
        chips={[{ label: "New doc", kind: "doc" }]}
      />
      <h2 className="app-h2">Your renders</h2>
      <Suspense fallback={<Skeleton />}>
        <List searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
