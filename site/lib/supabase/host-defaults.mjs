// The design system a person's new designs and decks start on, on the hosted site (lib/defaults.mjs keeps it in a file on
// the laptop). The database has no field for it, so it is the name of one small file in the person's own folder of the
// bucket, <person>/.defaults/system/<time>-<id, as hex>: a name is read from the list, so a set is seen at once
// everywhere, where a file's bytes could still come from a cache. The newest name counts, and the older ones go.
// "none" is a name too, so clearing it never loses to an older one.
//
//   get(supabase, user) -> {designSystem: {id, title} | null}     null too while that system is in the trash
//   set(supabase, user, {designSystem: id | null}) -> get()
//
// Every read and write names the person: their own folder (bucketOf, host.mjs ownBucket), and only rows they own.

import crypto from "node:crypto";

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const NAME = /^(\d{13})-([0-9a-f]{8})-(none|(?:[0-9a-f]{2}){1,64})$/;

export function openDefaults({ bucketOf, HostError }) {
  const dir = (user) => `${user.id}/.defaults/system`;

  // The names there are, newest first.
  async function names(supabase, user) {
    const { data, error } = await bucketOf(supabase, user.id).list(dir(user), { limit: 100, sortBy: { column: "name", order: "desc" } });
    if (error) throw new HostError(502, `could not read what new designs start on: ${error.message}`);
    return (data || []).map((e) => e.name).filter((n) => NAME.test(n)).sort().reverse();
  }
  async function system(supabase, user, id) {
    if (typeof id !== "string" || !ID.test(id)) return null;
    const { data, error } = await supabase.from("renders").select("id, title, kind").eq("id", id).eq("owner_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw new HostError(502, `could not read the design system: ${error.message}`);
    return data?.kind === "design-system" ? { id: data.id, title: data.title } : null;
  }
  const idIn = (name) => { const v = NAME.exec(name || "")?.[3]; return !v || v === "none" ? null : Buffer.from(v, "hex").toString("latin1"); };

  async function get(supabase, user) {
    const id = idIn((await names(supabase, user))[0]);
    return { designSystem: id ? await system(supabase, user, id) : null };
  }

  async function set(supabase, user, body) {
    if (!body || typeof body !== "object" || !("designSystem" in body)) throw new HostError(400, "designSystem is needed: a design system's id, or null for none");
    const id = body.designSystem, is = id === null ? null : await system(supabase, user, id);
    if (id !== null && !is) throw new HostError(400, `no design system ${JSON.stringify(id)}`);
    const had = await names(supabase, user), store = bucketOf(supabase, user.id);
    // After every one there is, also when another machine's clock runs ahead of this one's.
    const at = Math.max(Date.now(), Number(NAME.exec(had[0] || "")?.[1] || 0) + 1);
    const name = `${String(at).padStart(13, "0")}-${crypto.randomBytes(4).toString("hex")}-${id === null ? "none" : Buffer.from(id, "latin1").toString("hex")}`;
    const { error } = await store.upload(`${dir(user)}/${name}`, Buffer.from("1"), { contentType: "application/octet-stream" });
    if (error) throw new HostError(502, `could not save what new designs start on: ${error.message}`);
    if (had.length) {
      const { error: left } = await store.remove(had.map((n) => `${dir(user)}/${n}`));
      if (left) console.error("renders: old defaults stayed", left.message);      // older names never count
    }
    return { designSystem: is };
  }
  return { get, set };
}
