"use client";

const NAME: Record<string, string> = { design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system" };

// A button that makes a render, named by its kind and the person's own local time ("Design, 17 Dec 16:52") rather
// than Untitled; a doc stays untitled and Your renders names it the same way. Without script the form still posts and the server names it.
export function NewRender({ kind, className, children }: { kind: string; className: string; children: React.ReactNode }) {
  return (
    <form
      action="/api/renders"
      method="post"
      onSubmit={(e) => {
        // A sheet's TODAY() goes by the clock of the person who makes it, also when their agent reads it.
        if (kind === "sheet") (e.currentTarget.elements.namedItem("zone") as HTMLInputElement).value = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        // A doc keeps its own empty Title (the doc page shows a placeholder); the list names it by date instead.
        if (kind === "doc") return;
        const when = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "");
        (e.currentTarget.elements.namedItem("title") as HTMLInputElement).value = `${NAME[kind] || "Render"}, ${when}`;
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="title" value="" />
      {kind === "sheet" && <input type="hidden" name="zone" value="" />}
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}
