// Deleting an account: the person's files in the bucket first, then the auth user. Their rows (renders, trash
// included, and agent tokens) go with the user by the foreign keys' on delete cascade.
//
// Takes a service-role client, so only ever call it with the id of the person who is signed in and asked for it.

import { ownBucket } from "./host.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Every file under a folder of the bucket, however deep. Folders come back from list() without an id, and the
// storage server may hand their names back in lower case, so these paths are only a guide (see below).
async function walk(storage, prefix) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const e of data) {
      const p = `${prefix}/${e.name}`;
      if (e.id) out.push(p);
      else out.push(...(await walk(storage, p)));
    }
    if (data.length < 1000) break;
  }
  return out;
}

export async function deleteAccount(admin, userId) {
  if (!UUID.test(userId || "")) throw new Error("deleteAccount: not a user id");
  const storage = ownBucket(admin, userId);

  // The exact paths: each render (trash included) lists its binary files, kept at <user>/<render>/<path>.
  const { data: rows, error: rowsError } = await admin.from("renders").select("id, blobs:content->blobs").eq("owner_id", userId);
  if (rowsError) throw rowsError;
  const paths = new Set();
  for (const r of rows || []) for (const rel of Object.keys(r.blobs || {})) paths.add(`${userId}/${r.id}/${rel}`);
  // Anything else in the folder, with the render folder's name put back in its real case.
  const ids = (rows || []).map((r) => r.id);
  for (const p of await walk(storage, userId)) {
    const [, folder, ...rest] = p.split("/");
    const real = ids.filter((id) => id.toLowerCase() === folder.toLowerCase());
    for (const id of real.length ? real : [folder]) paths.add([userId, id, ...rest].join("/"));
  }

  const all = [...paths];
  let removed = 0;
  for (let i = 0; i < all.length; i += 500) {
    const { data, error } = await storage.remove(all.slice(i, i + 500));
    if (error) throw error;
    removed += data?.length || 0;
  }
  // Nothing may be left behind before the account itself goes.
  const left = await walk(storage, userId);
  if (left.length) throw new Error(`deleteAccount: ${left.length} file(s) could not be removed`);

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw error;
  return { files: removed };
}
