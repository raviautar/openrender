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
      <div className="app-tools"><h1 className="app-head-title">Your renders</h1></div>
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
        <p className="app-empty-help"><a href="/signin?next=/renders" className="app-side-link">Sign in</a> to see your renders.</p>
      </div>
    );
  }
  const q = await searchParams;
  // Fixed words per code, never text from the URL.
  const error = q.error === "create_failed" ? "Couldn't make it just now. Try again."
    : q.error === "delete_failed" ? "Couldn't delete it just now. Try again."
    : q.error ? "That didn't work. Try again." : null;
  const onward = safeNext(q.next, "");
  const renders = (await theHost().list(supabase, user)) as Render[];
  // Nothing yet: what comes first is his agent, connected or not.
  const agent = renders.length ? true : ((await supabase.from("agent_tokens").select("id", { count: "exact", head: true })).count ?? 1) > 0;
  return (
    <>
      {error && <p className="app-error" role="alert">{error}</p>}
      {q.account === "switched" && <p className="app-note" role="status">That link signed you in as <b>{user.email}</b>, not the account you were in. <a href={onward || "/signout"} className="app-side-link">{onward ? "Carry on" : "Not you? Sign out"}</a>.</p>}
      {q.account === "same" && <p className="app-note" role="status">That link was already used or has expired. You&apos;re still signed in as <b>{user.email}</b>.</p>}
      {/* A link from OpenRender on a computer, to a folder or the archive: said, and all of them shown. */}
      {(q.folder !== undefined || q.archive !== undefined || q.archived !== undefined) && <p className="app-note" role="status">Folders and the archive aren&apos;t on the hosted site yet. These are all your renders.</p>}
      {q.deleted && <p className="app-note" role="status">Moved to the Trash. It waits there for {TRASH_DAYS} days: <a href="/trash" className="app-side-link">open the Trash</a>.</p>}
      {/* The welcome only while there is nothing yet: after that his renders come first. */}
      {!renders.length && <Banner
        before="Everything you and your agent"
        italic="make."
        body={agent ? "Only you can see these. Ask your agent for one, or start something yourself." : "Only you can see these. Connect your agent and ask it for one, or start something yourself."}
        connect={!agent}
        primary={{ label: "New design", kind: "design" }}
        chips={[{ label: "New doc", kind: "doc" }]}
      />}
      <RendersList initial={renders} now={Date.now()} agent={agent} />
    </>
  );
}

export default function RendersPage({ searchParams }: { searchParams: Query }) {
  return (
    <main className="app-main">
      <Suspense fallback={<Skeleton />}>
        <List searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
