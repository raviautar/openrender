import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { personAndClient } from "@/lib/supabase/hosted";
import { siteUrl } from "@/lib/supabase/env";
import { Banner } from "../banner";
import { MakeToken, Snippet } from "./make-token";
import { commands } from "./commands";
import { revokeToken } from "./actions";
import "./connect.css";

export const metadata: Metadata = { title: "Connect your agent" };

type Token = { id: string; name: string; prefix: string; created_at: string; last_used_at: string | null };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" }) : "never");

async function Tokens() {
  await io();
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) {
    return <p className="app-empty-help"><a href="/signin?next=/connect" className="app-side-link">Sign in</a> to make a token.</p>;
  }
  const { data } = await supabase.from("agent_tokens").select("id, name, prefix, created_at, last_used_at").order("created_at", { ascending: false });
  const tokens = (data || []) as Token[];
  if (!tokens.length) return <p className="app-empty-help">No tokens yet.</p>;
  return (
    <ul className="app-list">
      {tokens.map((t) => (
        <li key={t.id} className="app-row">
          <div className="app-open app-open-static">
            <span className="app-title">{t.name}</span>
            <code className="app-prefix">{t.prefix}…</code>
            <span className="app-when">Made {day(t.created_at)} · used {day(t.last_used_at)}</span>
          </div>
          <details className="app-del">
            <summary className="app-link" aria-label={`Revoke ${t.name}`}>Revoke</summary>
            <form action={revokeToken} className="app-pop">
              <input type="hidden" name="id" value={t.id} />
              <span>The agent loses access at once.</span>
              <button type="submit" className="btn btn-sm btn-dark">Revoke</button>
            </form>
          </details>
        </li>
      ))}
    </ul>
  );
}

export default function ConnectPage() {
  const mcpUrl = `${siteUrl()}/api/mcp`;
  const example = commands(mcpUrl, "ort_YOUR_TOKEN");
  return (
    <main className="app-main">
      <Banner
        before="Connect your"
        italic="agent."
        body="Give Claude Code, Cursor or any MCP client a token, and it makes and edits your renders here. Only yours."
      />
      <div className="app-steps">
      <section>
      <h2 className="app-h2">1. Make a token</h2>
      <MakeToken mcpUrl={mcpUrl} />
      </section>
      <section>
      <h2 className="app-h2">2. Add OpenRender to your agent</h2>
      <p className="app-sub app-sub-tight">The server is <code>{mcpUrl}</code>. Your new token is filled in above; this is the shape:</p>
      <p className="app-step-label">Claude Code</p>
      <Snippet text={example.claude} />
      <p className="app-step-label">Cursor, Windsurf and other MCP clients (mcp.json)</p>
      <Snippet text={example.json} />
      <p className="app-sub app-sub-tight">Then ask it to make a design or a doc. It hands you the link; open it here.</p>
      </section>
      </div>
      <h2 className="app-h2 app-gap">Your tokens</h2>
      <Suspense fallback={<div className="app-list"><span className="app-skel app-skel-row" /></div>}>
        <Tokens />
      </Suspense>
    </main>
  );
}
