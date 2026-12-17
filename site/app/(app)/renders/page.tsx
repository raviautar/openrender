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

function when(iso: string) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

async function List({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();   // request time: the session check and the times below read the clock
  const { supabase, user } = await personAndClient();
  if (!user) redirect("/signin?next=/renders");
  const q = await searchParams;
  const error = typeof q.error === "string" ? q.error : null;
  const renders = (await theHost().list(supabase)) as Render[];
  return (
    <>
      <p className="muted small">Signed in as {user.email}</p>
      {error && <p className="app-error" role="alert">{error}</p>}
      {q.deleted && <p className="app-note" role="status">Deleted.</p>}
      <div className="app-new">
        {NEW.map((n) => (
          <form key={n.kind} action="/api/renders" method="post">
            <input type="hidden" name="kind" value={n.kind} />
            <button type="submit" className="app-new-card">
              <strong>{n.label}</strong>
              <span className="muted small">{n.hint}</span>
            </button>
          </form>
        ))}
      </div>
      {renders.length === 0 ? (
        <p className="muted app-empty">Nothing here yet. Start a design or a doc, or point your agent at this site.</p>
      ) : (
        <ul className="app-list">
          {renders.map((r) => (
            <li key={r.id} className="app-row">
              <a href={`/a/${encodeURIComponent(r.id)}`} className="app-open">
                <span className="app-kind">{KIND_LABEL[r.type] || r.type}</span>
                <span className="app-title">{r.title || "Untitled"}</span>
                <span className="muted small">{when(r.updatedAt)}</span>
              </a>
              <details className="app-del">
                <summary className="app-link">Delete</summary>
                <form action={`/api/renders/${encodeURIComponent(r.id)}/delete`} method="post">
                  <button type="submit" className="btn btn-sm btn-dark">Delete for good</button>
                </form>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function RendersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <main className="app-main">
      <h1 className="h2">Your renders</h1>
      <Suspense fallback={<p className="muted">Loading your renders…</p>}>
        <List searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
