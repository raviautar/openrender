// Saving a draft, or starting one over another, when the server asks first: it answers 409 with what would be lost,
// the person says which way, and the same request goes again naming exactly that. No dependencies, so a test runs it
// against the server. post(path, body) and ask({title, body, confirm}) -> true or false come from the page.

// The documents in plain words: "the page, app.js and the source “Weeks”".
export function docNames(paths, datasets = {}) {
  const names = paths.map((p) => {
    const [kind, name] = p.split("/");
    if (kind === "datasets") return `the source “${datasets[name]?.title || name}”`;
    if (p === "dash/params") return "the filters' defaults";
    return name === "index.html" ? "the page" : name;
  });
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "";
}
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// {saved} with the server's answer, or {cancelled: true}: the draft stays as it was.
export async function saveDraft({ post, ask, id, datasets }) {
  let overwrite = null;
  for (;;) {
    try { return { saved: await post(`drafts/${encodeURIComponent(id)}/save`, overwrite ? { overwrite } : {}) }; } catch (e) {
      const c = e.status === 409 && e.data?.conflicts;
      if (!c) throw e;
      const ok = await ask({
        title: "The dashboard changed since this draft began",
        body: `${up(docNames(Object.keys(c), datasets))} changed there and in the draft. Saving puts the draft's in place; Version history keeps the dashboard as it is now. To keep both, cancel and ask your agent to bring the changes into the draft.`,
        confirm: "Save the draft",
      });
      if (!ok) return { cancelled: true };
      overwrite = { ...overwrite, ...c };
    }
  }
}

// {started} with the new draft, or {kept: the unsaved draft there already}.
export async function startDraft({ post, ask, kind, from = null, formats = {} }) {
  let replace = [];
  for (;;) {
    try { return { started: await post("drafts", { kind, ...(from ? { from } : {}), ...(replace.length ? { replace } : {}) }) }; } catch (e) {
      const there = e.status === 409 && e.data?.drafts;
      if (!there?.length) throw e;
      const name = formats[there[0].kind] || "Dashboard";
      const ok = await ask({
        title: "Replace your unsaved draft?",
        body: `The ${name} draft isn't saved yet. A new draft takes its place. Cancel to go back to it.`,
        confirm: "Replace it",
      });
      if (!ok) return { kept: there[0] };
      replace = [...replace, ...there.map((d) => d.id)];
    }
  }
}
