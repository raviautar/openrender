"use client";
// Your renders couldn't be loaded (the database didn't answer, or the page broke): said in its own words, with Try
// again, instead of the bare error page.
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="app-empty" role="alert">
      <p className="app-empty-title">Couldn&apos;t load your renders</p>
      <p className="app-empty-help">Nothing is lost: they are kept. Try again in a moment.</p>
      <button type="button" className="app-chip" onClick={() => retry()}>Try again</button>
    </div>
  );
}
