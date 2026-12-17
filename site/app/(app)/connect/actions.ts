"use server";

import { revalidatePath } from "next/cache";
import { newToken } from "@/lib/supabase/agent.mjs";
import { personAndClient } from "@/lib/supabase/hosted";

export type MadeToken = { token?: string; error?: string };

// A new agent token for the signed-in person. The token is shown once and never stored; only its hash is.
export async function makeToken(_prev: MadeToken, form: FormData): Promise<MadeToken> {
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) return { error: "Sign in again to make a token." };
  const name = String(form.get("name") || "").trim().slice(0, 80) || "My agent";
  const t = newToken();
  const { error } = await supabase.from("agent_tokens").insert({ name, token_hash: t.hash, prefix: t.prefix });
  if (error) {
    console.error("tokens: could not make one", error.message);
    return { error: "Couldn't make a token just now. Try again." };
  }
  revalidatePath("/connect");
  return { token: t.token };
}

// Revokes one of the person's tokens: any agent using it loses access at once.
export async function revokeToken(form: FormData): Promise<void> {
  const { supabase, user } = await personAndClient();
  if (!user || !supabase) return;
  const id = String(form.get("id") || "");
  const { error } = await supabase.from("agent_tokens").delete().eq("id", id);
  if (error) console.error("tokens: could not revoke", error.message);
  revalidatePath("/connect");
}
