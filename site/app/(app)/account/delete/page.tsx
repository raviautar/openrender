import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { personAndClient } from "@/lib/supabase/hosted";
import "./delete.css";

export const metadata: Metadata = { title: "Delete your account" };

type Query = Promise<Record<string, string | string[] | undefined>>;

const n = (count: number | null, one: string, many: string) => `${count ?? 0} ${count === 1 ? one : many}`;

// The confirm step: what goes, then one button. The work is done by POST /api/account/delete.
async function Confirm({ searchParams }: { searchParams: Query }) {
  await io();
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) {
    return <p className="app-empty-help"><a href="/signin?next=/account/delete" className="app-side-link">Sign in</a> first, then you can delete your account.</p>;
  }
  const q = await searchParams;
  const [renders, tokens] = await Promise.all([
    supabase.from("renders").select("id", { count: "exact", head: true }),
    supabase.from("agent_tokens").select("id", { count: "exact", head: true }),
  ]);
  return (
    <>
      {q.error && <p className="app-error" role="alert">Your account dug its heels in. Try again in a moment.</p>}
      <div className="acct-box">
        <p className="acct-lead">Sad to see you go. This deletes <strong>{user.email}</strong> and everything in it:</p>
        <ul className="acct-list">
          <li>{n(renders.count, "render", "renders")}, the trash included, with their files</li>
          <li>{n(tokens.count, "agent token", "agent tokens")}, so connected agents lose access at once</li>
          <li>your sign-in, so this email starts fresh if you come back</li>
        </ul>
        <p className="acct-warn">There&apos;s no undo for this one. Want a copy first? Open a render and export it.</p>
        <form action="/api/account/delete" method="post" className="acct-actions">
          <input type="hidden" name="confirm" value="delete" />
          <button type="submit" className="btn btn-sm acct-danger">Yes, delete everything</button>
          <a href="/renders" className="btn btn-sm btn-quiet">Actually, keep it</a>
        </form>
      </div>
    </>
  );
}

export default function DeleteAccountPage({ searchParams }: { searchParams: Query }) {
  return (
    <main className="app-main acct">
      <h1 className="app-h1">Leaving us?</h1>
      <Suspense fallback={<div className="acct-box app-skel" aria-busy="true" />}>
        <Confirm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
