"use client";

import { useState } from "react";

/** A code block with a Copy button that says Copied for a moment. */
export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const t = document.createElement("textarea");
      t.value = code;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div className="code-wrap">
      <pre className="code">{code}</pre>
      <button type="button" className={`code-copy${copied ? " done" : ""}`} onClick={copy} aria-label={copied ? "Copied" : `Copy ${label ?? "code"}`}>
        {copied ? "Copied ✓" : "Copy"}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to the clipboard" : ""}
      </span>
    </div>
  );
}
