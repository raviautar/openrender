"use client";

import { useEffect, useRef, useState } from "react";
import { commands, EXAMPLE } from "./commands";

export type Token = { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });

// hold: there is no token yet, so what is here can't be used: goes to step 1 instead of copying it.
function Copy({ text, hold }: { text: string; hold?: () => void }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="app-copy"
      onClick={() => { if (hold) return hold(); navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }); }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

// A block of code with its Copy button beside it, never over the text.
// words: something to say to an agent, not a line of code, so it wraps.
function Snippet({ label, text, words, hold, children }: { label?: string; text: string; words?: boolean; hold?: () => void; children?: React.ReactNode }) {
  return (
    <div className="app-snippet-block">
      {label && <p className="app-step-label">{label}</p>}
      <div className="app-snippet-row">
        <div className={words ? "app-snippet app-snippet-words" : "app-snippet"}><pre><code>{text}</code></pre></div>
        <Copy text={text} hold={hold} />
      </div>
      {children && <p className="app-snippet-note">{children}</p>}
    </div>
  );
}

// The two steps and the token list as one piece: a new token is shown once and filled into every snippet, and
// revoking it takes it back out. Plain fetches to /api/tokens, so a page left open across a deploy still works.
export function Connect({ mcpUrl, initial }: { mcpUrl: string; initial: Token[] }) {
  const [tokens, setTokens] = useState(initial);
  const [made, setMade] = useState<{ token: string; id: string } | null>(null);
  const [leaving, setLeaving] = useState(false);   // "Make another" waiting for a yes: the token on screen goes with it
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);   // the token whose Revoke is waiting for a yes
  const [revoking, setRevoking] = useState<string[]>([]);   // the ones on their way out, said so until they're gone
  const [came, setCame] = useState(false);   // an agent has come in with the token on screen
  const [first, setFirst] = useState(false);   // Copy pressed before there was a token
  const nameBox = useRef<HTMLInputElement>(null);
  const c = commands(mcpUrl, made?.token || "ort_YOUR_TOKEN");
  const hold = made || tokens.length ? undefined : () => { setFirst(true); nameBox.current?.focus(); };

  // Whether it worked is said here, not left to guess: looked at every few seconds while the page is in sight, half an hour at most.
  useEffect(() => {
    if (!made || came) return;
    const until = Date.now() + 30 * 60e3;
    let off = false;
    const look = async () => {
      if (document.hidden || Date.now() > until) return;
      const list: Token[] | undefined = await fetch("/api/tokens", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.tokens).catch(() => undefined);
      if (off || !list?.find((t) => t.id === made.id)?.last_used_at) return;
      setTokens(list); setCame(true);
    };
    const t = setInterval(look, 4000);
    addEventListener("focus", look);
    return () => { off = true; clearInterval(t); removeEventListener("focus", look); };
  }, [made, came]);

  async function make(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(null);
    const name = String(new FormData(e.currentTarget).get("name") || "");
    const res = await fetch("/api/tokens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !body?.token) { setError(body?.error || "Couldn't make a token just now. Try again."); return; }
    setLeaving(false); setCame(false); setFirst(false);
    setMade({ token: body.token, id: body.row.id });
    setTokens((list) => [body.row, ...list]);
  }

  async function revoke(t: Token) {
    setAsking(null); setError(null);
    setRevoking((ids) => [...ids, t.id]);
    const res = await fetch(`/api/tokens/${encodeURIComponent(t.id)}`, { method: "DELETE" }).catch(() => null);
    setRevoking((ids) => ids.filter((x) => x !== t.id));
    if (!res?.ok && res?.status !== 404) { setError("Couldn't revoke it just now. Try again."); return; }
    setTokens((list) => list.filter((x) => x.id !== t.id));
    if (made?.id === t.id) setMade(null);
  }

  return (
    <>
      <div className="app-steps">
        <section>
          <h2 className="app-h2">1. Make a token</h2>
          {made ? (
            <div className="app-token-made" role="status">
              <p className="app-token-note"><strong>Here&apos;s your token.</strong> Copy it now: it won&apos;t be shown again. It&apos;s already filled in under step 2.</p>
              <Snippet text={made.token} />
              <p className="app-came" data-came={came || undefined} role="status">{came ? "Your agent is connected. Ask it for something:" : "Waiting for your agent. This line says when it has connected."}</p>
              {came && <Snippet text={EXAMPLE} words />}
              {leaving ? (
                <span className="app-ask">
                  <span>Make another token? This one won&apos;t be shown again.</span>
                  <button type="button" className="btn btn-sm btn-dark" onClick={() => { setLeaving(false); setMade(null); }}>Make another</button>
                  <button type="button" className="app-link" onClick={() => setLeaving(false)}>Cancel</button>
                </span>
              ) : <button type="button" className="app-link" onClick={() => setLeaving(true)}>Make another</button>}
            </div>
          ) : (
            <form onSubmit={make} className="app-token-form">
              <label className="app-field">
                <span>Name it after the agent or machine</span>
                <input ref={nameBox} name="name" placeholder="Claude Code on my laptop" maxLength={80} autoComplete="off" />
              </label>
              <button type="submit" className="btn btn-dark" disabled={busy}>{busy ? "Making it…" : "Make a token"}</button>
              {first && <p className="app-first" role="status">Make a token first: it goes into the lines to copy.</p>}
            </form>
          )}
          {error && <p className="app-error" role="alert">{error}</p>}
        </section>
        <section>
          <h2 className="app-h2">2. Add OpenRender to your agent</h2>
          <p className="app-sub app-sub-tight app-on-phone">On a phone? Open this page on the computer your agent runs on: the lines below are for there.</p>
          <p className="app-sub app-sub-tight">
            OpenRender&apos;s address for agents (its MCP server) is <code>{mcpUrl}</code>. {made ? "Your new token is filled in below." : "Make a token first and it's filled in below."}
          </p>
          <Snippet label="Claude Code" text={c.claude} hold={hold}>
            Then start a new session. Does it say openrender already exists? Run <code>claude mcp remove --scope user openrender</code> first.
          </Snippet>
          <Snippet label="Codex" text={c.codex} hold={hold}>
            The first line gives Codex the token in this terminal only. Add it to <code>~/.zshrc</code> (or <code>~/.bashrc</code>) too, so the next one has it.
          </Snippet>
          <Snippet
            label="Claude Desktop"
            text={c.desktop}
            hold={hold}
          >
            Goes in <code>claude_desktop_config.json</code>: on a Mac in <code>~/Library/Application Support/Claude</code>, on Windows in <code>%APPDATA%\Claude</code>. Then start Claude Desktop again.
          </Snippet>
          <Snippet label="Cursor, Grok Build, Devin Desktop and others" text={c.json} hold={hold}>
            For Cursor it goes in <code>~/.cursor/mcp.json</code>. Most other agents that use MCP take a server in this shape too.
          </Snippet>
          <h2 className="app-h2 app-gap">3. Ask it for something</h2>
          <Snippet label="For example" text={EXAMPLE} words />
          <p className="app-sub app-sub-tight">It gives you a link, and you watch it being made. All it makes is in <a href="/renders" className="app-side-link">Your renders</a>, on your phone too once you sign in there.</p>
        </section>
      </div>

      <h2 className="app-h2 app-gap">Your tokens</h2>
      {tokens.length === 0 ? <p className="app-empty-help">No tokens yet. Make one above to connect your agent.</p> : (
        <ul className="app-list app-tokens">
          {tokens.map((t) => (
            <li key={t.id} className={asking === t.id ? "app-row app-row-asking" : "app-row"}>
              <div className="app-open app-open-static">
                <span className="app-title">{t.name}</span>
                <code className="app-prefix">{t.prefix}…</code>
                <span className="app-when" suppressHydrationWarning>Made {day(t.created_at)} · {t.last_used_at ? `last used ${day(t.last_used_at)}` : "never used"}</span>
              </div>
              <div className="app-del">
                {revoking.includes(t.id) ? <span className="app-when" role="status">Revoking…</span> : asking === t.id ? (
                  <span className="app-ask">
                    <span>Revoke it? The agent loses access right away.</span>
                    <button type="button" className="btn btn-sm btn-dark" onClick={() => revoke(t)}>Revoke</button>
                    <button type="button" className="app-link" onClick={() => setAsking(null)}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" className="app-link" aria-label={`Revoke ${t.name}`} onClick={() => setAsking(t.id)}>Revoke</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
