import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { headers } from "next/headers";
import { personAndClient } from "@/lib/supabase/hosted";
import { siteUrl } from "@/lib/supabase/env";
import { Banner } from "../banner";
import { Connect, type Token } from "./make-token";
import "./connect.css";

export const metadata: Metadata = { title: "Connect your agent" };

async function Steps() {
  await io();
  // Without NEXT_PUBLIC_SITE_URL (a preview deploy) the address is the one this page was opened at.
  const mcpUrl = `${siteUrl(undefined, await headers())}/api/mcp`;
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) {
    return <p className="app-empty-help"><a href="/signin?next=/connect" className="app-side-link">Sign in</a> and we&apos;ll make your agent a token.</p>;
  }
  const { data } = await supabase.from("agent_tokens").select("id, name, prefix, created_at, last_used_at").order("created_at", { ascending: false });
  return <Connect mcpUrl={mcpUrl} initial={(data || []) as Token[]} />;
}

export default function ConnectPage() {
  return (
    <main className="app-main">
      <Banner
        before="Connect your"
        italic="agent."
        body="Give Claude Code, Codex, Cursor, Grok Build, Devin Desktop or any other agent that uses MCP a token, a key of its own, and it can make and edit your renders. Only yours, nobody else's."
      />
      <Suspense fallback={<div className="app-steps"><span className="app-skel app-skel-row" /><span className="app-skel app-skel-row" /></div>}>
        <Steps />
      </Suspense>
    </main>
  );
}
