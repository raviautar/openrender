"use client";

import { useState } from "react";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
}

/** A quiet line for people working with an agent: the one prompt to paste, and the page as Markdown. */
export function AgentBar({ prompt, md }: { prompt: string; md: string }) {
  const [done, setDone] = useState<"prompt" | "md" | null>(null);
  const copy = async (what: "prompt" | "md") => {
    await copyText(what === "prompt" ? prompt : md);
    setDone(what);
    setTimeout(() => setDone(null), 1600);
  };
  return (
    <div className="hm-agentbar">
      <span className="hm-agentbar-label">Give your agent this line</span>
      <code className="hm-agentbar-prompt">{prompt}</code>
      <button type="button" className="hm-linkbtn" onClick={() => copy("prompt")}>
        {done === "prompt" ? "Copied ✓" : "Copy"}
      </button>
      <span className="hm-agentbar-sep" aria-hidden="true" />
      <button type="button" className="hm-linkbtn" onClick={() => copy("md")}>
        {done === "md" ? "Copied ✓" : "Copy page as Markdown"}
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? "Copied to the clipboard" : ""}
      </span>
    </div>
  );
}
