"use client";

import { useActionState, useState } from "react";
import { makeToken, type MadeToken } from "./actions";
import { commands } from "./commands";

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="app-copy"
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }); }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function Snippet({ text }: { text: string }) {
  return (
    <div className="app-snippet">
      <pre><code>{text}</code></pre>
      <Copy text={text} />
    </div>
  );
}

// Makes a token and shows it once, already filled into the commands.
export function MakeToken({ mcpUrl }: { mcpUrl: string }) {
  const [state, action, pending] = useActionState<MadeToken, FormData>(makeToken, {});
  if (state.token) {
    const c = commands(mcpUrl, state.token);
    return (
      <div className="app-token-made" role="status">
        <p className="app-token-note"><strong>Here&apos;s your token.</strong> Copy it now: it won&apos;t be shown again.</p>
        <Snippet text={state.token} />
        <p className="app-step-label">Claude Code</p>
        <Snippet text={c.claude} />
        <p className="app-step-label">Cursor, Windsurf and other MCP clients (mcp.json)</p>
        <Snippet text={c.json} />
      </div>
    );
  }
  return (
    <form action={action} className="app-token-form">
      <label className="app-field">
        <span>Name it after the agent or machine</span>
        <input name="name" placeholder="Claude Code on my laptop" maxLength={80} autoComplete="off" />
      </label>
      <button type="submit" className="btn btn-dark" disabled={pending}>{pending ? "Making it…" : "Make a token"}</button>
      {state.error && <p className="app-error" role="alert">{state.error}</p>}
    </form>
  );
}
