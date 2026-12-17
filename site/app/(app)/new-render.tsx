"use client";

const NAME: Record<string, string> = { design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet" };

// A button that makes a render, named by its kind and the person's own local time ("Design, 17 Dec 16:52") rather
// than Untitled. Without script the form still posts and the server names it.
export function NewRender({ kind, className, children }: { kind: string; className: string; children: React.ReactNode }) {
  return (
    <form
      action="/api/renders"
      method="post"
      onSubmit={(e) => {
        const when = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "");
        (e.currentTarget.elements.namedItem("title") as HTMLInputElement).value = `${NAME[kind] || "Render"}, ${when}`;
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="title" value="" />
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}
