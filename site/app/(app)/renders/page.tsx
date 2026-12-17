import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { personAndClient, theHost } from "@/lib/supabase/hosted";

export const metadata: Metadata = { title: "Your renders" };

const KIND_LABEL: Record<string, string> = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
const NEW = [
  { kind: "design", label: "New design", hint: "Boards your agent draws, side by side" },
  { kind: "doc", label: "New doc", hint: "Writing you and your agent edit together" },
];

type Render = { id: string; type: string; title: string; updatedAt: string };
type Query = Promise<Record<string, string | string[] | undefined>>;

function when(iso: string) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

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
  if (!user) redirect("/signin?next=/renders");
  const q = await searchParams;
  const error = typeof q.error === "string" ? q.error : null;
  const renders = (await theHost().list(supabase)) as Render[];
  const count = (k: string) => renders.filter((r) => r.type === k).length;
  return (
    <>
      {error && <p className="app-error" role="alert">{error}</p>}
      {q.deleted && <p className="app-note" role="status">Deleted.</p>}
      <div className="app-stats">
        <div><strong>{renders.length}</strong><span>Renders</span></div>
        <div><strong>{count("design")}</strong><span>Designs</span></div>
        <div><strong>{count("doc")}</strong><span>Docs</span></div>
      </div>
      {renders.length === 0 ? (
        <div className="app-empty">
          <p className="app-empty-title">No renders yet</p>
          <p className="app-empty-help">Start a design or a doc above, or have your agent make one.</p>
        </div>
      ) : (
        <ul className="app-list">
          {renders.map((r) => (
            <li key={r.id} className="app-row">
              <a href={`/a/${encodeURIComponent(r.id)}`} className="app-open">
                <span className="app-kind">{KIND_LABEL[r.type] || r.type}</span>
                <span className="app-title">{r.title || "Untitled"}</span>
                <span className="app-when">{when(r.updatedAt)}</span>
              </a>
              <details className="app-del">
                <summary className="app-link" aria-label={`Delete ${r.title || "Untitled"}`}>Delete</summary>
                <form action={`/api/renders/${encodeURIComponent(r.id)}/delete`} method="post" className="app-pop">
                  <span>Delete it for good?</span>
                  <button type="submit" className="btn btn-sm btn-dark">Delete</button>
                </form>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function RendersPage({ searchParams }: { searchParams: Query }) {
  return (
    <main className="app-main">
      <h1 className="app-h1">Your renders</h1>
      <p className="app-sub">Only you can see these. Open one to edit it in the OpenRender viewer.</p>
      <div className="app-new">
        {NEW.map((n) => (
          <form key={n.kind} action="/api/renders" method="post">
            <input type="hidden" name="kind" value={n.kind} />
            <button type="submit" className="app-new-card">
              <strong>{n.label}</strong>
              <span>{n.hint}</span>
            </button>
          </form>
        ))}
      </div>
      <Suspense fallback={<Skeleton />}>
        <List searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
