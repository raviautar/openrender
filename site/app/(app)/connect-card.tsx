import Link from "next/link";
import { io } from "next/cache";
import { personAndClient } from "@/lib/supabase/hosted";

// The sidebar's "Connect your agent" card, only until an agent is connected: once he has a token it says nothing new
// (Connect your agent stays in the list above it).
export async function ConnectCard() {
  await io();
  const { supabase, user } = await personAndClient();
  if (user) {
    const { count, error } = await supabase.from("agent_tokens").select("id", { count: "exact", head: true });
    if (!error && (count || 0) > 0) return null;
  }
  return (
    <div className="app-side-card">
      <strong>Connect your agent</strong>
      <span>Give it a token and it works right here, just like OpenRender on your own computer.</span>
      <Link href="/local" prefetch={false} className="app-side-link">Or run it locally →</Link>
    </div>
  );
}
