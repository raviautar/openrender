"use client";

import { useRef, useState } from "react";

type Made = { id?: string; type?: string; url: string; skipped?: string[]; notes?: string[]; error?: string };
const MOST = 4.4 * 1024 * 1024;   // what one request to the site may hold (viewer/design-files.js says the same inside a render)

// A PowerPoint file as a deck, or a design's .zip as that design: picked here, made by POST /api/artifacts/import, then its
// page. What didn't come along is listed first.
// How a file is made smaller, by what it is.
const smaller = (name: string) => (/\.(xlsx|csv|tsv)$/i.test(name) ? "Save a smaller one first: fewer rows or tabs." : /\.(md|markdown)$/i.test(name) ? "Split it in two first." : "Make its pictures smaller first (in PowerPoint: File, Compress Pictures).");

export function ImportFile({ className }: { className: string }) {
  const pick = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy?: string; error?: string; made?: Made }>({});

  async function send(file: File) {
    if (file.size > MOST) return setState({ error: `That file is ${Math.ceil(file.size / 1048576)} MB and up to 4 MB fit here. ${smaller(file.name)}` });
    setState({ busy: file.name });
    try {
      const r = await fetch(`/api/artifacts/import?file=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "content-type": "application/zip" }, body: file });
      const made = (await r.json().catch(() => null)) as Made | null;
      if (!r.ok || !made?.url) throw new Error(made?.error || (r.status === 413 ? "That file is too big" : "Something went wrong. Try again?"));
      if (made.skipped?.length) return setState({ made });
      // What's good to know (the other addresses it loads from) is a quiet line on its page (viewer/artifact.js).
      if (made.notes?.length && made.id && made.type !== "slides") try { sessionStorage.setItem("oa-copied", JSON.stringify({ id: made.id, says: made.notes.join(" "), ms: 9000 })); } catch {}
      location.href = made.url;
    } catch (e) { setState({ error: `Not imported: ${e instanceof Error ? e.message : "try again?"}` }); }
  }

  return (
    <>
      <input
        ref={pick} type="file" hidden aria-label="A PowerPoint file or a design's .zip"
        accept=".pptx,.ppsx,.potx,.pptm,.ppsm,.potm,.zip"
        onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) send(f); }}
      />
      <button type="button" className={className} disabled={!!state.busy} onClick={() => pick.current?.click()}>
        {state.busy ? "Importing…" : "Import a PowerPoint or a design…"}
      </button>
      {state.error && <p role="alert" className="app-error" style={{ flexBasis: "100%", margin: 0 }}>{state.error}</p>}
      {state.made && (
        <div role="status" className="app-note" style={{ flexBasis: "100%" }}>
          <b>Imported, but not all of it.</b> <a href={state.made.url} className="app-side-link">Open it</a>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, maxHeight: 180, overflow: "auto" }}>
            {state.made.skipped!.map((line) => <li key={line}>{line}</li>)}
          </ul>
          {state.made.notes?.map((line) => <p key={line} style={{ margin: "8px 0 0" }}>{line}</p>)}
        </div>
      )}
    </>
  );
}
