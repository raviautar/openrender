// The hosted site's server (site/lib/supabase/host.mjs) over an in-memory stand-in for the parts of the Supabase client
// it calls, with the database's size checks and the storage server's rule for names. supabase/tests run the real one.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHost, jsonbSize } from "../site/lib/supabase/host.mjs";
import { ROOT } from "./helpers.mjs";

// A select column: its value in a row, "name:content->a->>b" reading into a JSON one.
function readCol(row, col) {
  const [, name, from] = /^(?:(\w+):)?(.+)$/.exec(col.trim());
  const [first, ...steps] = from.split(/(->>|->)/);
  let v = row[first];
  for (let i = 0; i < steps.length; i += 2) {
    v = v?.[steps[i + 1].replace(/^"|"$/g, "")] ?? null;
    if (steps[i] === "->>" && v != null && typeof v !== "string") v = JSON.stringify(v);
  }
  return [name || first, v];
}

// Postgres' like: % any run, _ one character, \ the next one as it is.
function like(text, pattern) {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    re += c === "%" ? "[\\s\\S]*" : c === "_" ? "[\\s\\S]" : (c === "\\" ? pattern[++i] : c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "iu").test(text ?? "");
}

export function fakeDb() {
  // What a test makes go wrong: wait (a delay), before (an error, its words or {message, code}, nothing done), after (done, but the answer is lost).
  const H = { wait: async () => {}, before: null, after: null, gets: 0 };
  const rows = [], files = new Map(), calls = [], born = new Map();   // files: the bucket; born: when each came in
  let clock = Date.parse("2026-12-01T10:00:00Z");
  const now = () => new Date((clock += 1000)).toISOString();

  function from(owner) {
    let op = "select", cols = "*", values = null, one = null, max = Infinity, order = null, counted = false, head = false, signal = null;
    const tests = [], q = {};
    const where = (t) => { tests.push(t); return q; };
    const get = (row, col) => readCol(row, col)[1];
    Object.assign(q, {
      select(c, o) { cols = c; counted = o?.count === "exact"; head = !!o?.head; return q; },
      update(v) { op = "update"; values = v; return q; },
      insert(v) { op = "insert"; values = v; return q; },
      delete() { op = "delete"; return q; },
      eq: (c, v) => where((r) => get(r, c) === v),
      is: (c, v) => where((r) => (get(r, c) ?? null) === v),
      in: (c, v) => where((r) => v.includes(get(r, c))),
      lt: (c, v) => where((r) => get(r, c) < v), gt: (c, v) => where((r) => get(r, c) != null && get(r, c) > v),
      lte: (c, v) => where((r) => get(r, c) != null && get(r, c) <= v), gte: (c, v) => where((r) => get(r, c) != null && get(r, c) >= v),
      neq: (c, v) => where((r) => get(r, c) !== v),
      not: (c, how, v) => { assert.equal(how, "is"); return where((r) => (get(r, c) ?? null) !== v); },
      ilike: (c, p) => where((r) => like(get(r, c), p)),
      filter: (c, how, p) => { assert.equal(how, "match"); return where((r) => new RegExp(p).test(get(r, c) ?? "")); },
      order(c, { ascending }) { order = [c, ascending ? 1 : -1]; return q; },
      limit(n) { max = n; return q; },
      single() { one = "must"; return q; },
      maybeSingle() { one = "may"; return q; },
      abortSignal(s) { signal = s; return q; },
      then: (ok, no) => (async () => {
        const i = { op, cols, values, owner };
        await H.wait(i);
        // supabase-js: a query whose signal was aborted answers an error, with nothing done
        if (signal?.aborted) return { data: null, error: { message: "AbortError: This operation was aborted", code: "" } };
        const no1 = await H.before?.(i); if (no1) return { data: null, error: no1.message ? no1 : { message: no1 } };
        const r = run();
        const no2 = await H.after?.(i); if (no2) return { data: null, error: { message: no2 } };
        return r;
      })().then(ok, no),
    });
    function run() {
      calls.push({ op, cols });
      let hit;
      // 20261217150000_renders.sql: renders_content_size, pg_column_size(content) <= 20 MB (a jsonb string is its UTF-8 bytes)
      if (values?.content) {
        let n = 0; for (const t of Object.values(values.content.files || {})) n += Buffer.byteLength(t);
        if (n > 20 * 1024 * 1024) return { data: null, error: { message: 'new row for relation "renders" violates check constraint "renders_content_size"', code: "23514" } };
      }
      // 20261218170000_render_cards.sql: renders_card_size, 64 KB
      if (values?.card && jsonbSize(values.card) > 64 * 1024) return { data: null, error: { message: 'new row for relation "renders" violates check constraint "renders_card_size"', code: "23514" } };
      if (op === "insert") {
        if (rows.some((r) => r.id === values.id)) return { data: null, error: { message: 'duplicate key value violates unique constraint "renders_pkey"', code: "23505" } };
        hit = [{ id: values.id, owner_id: owner, rev: 1, pinned: false, summary: "", card: null, activity: {}, opened_at: null, deleted_at: null, ...structuredClone(values), created_at: now(), updated_at: now() }];
        rows.push(hit[0]);
      } else {
        hit = rows.filter((r) => (owner == null || r.owner_id === owner) && tests.every((t) => t(r)));   // row level security
        if (op === "update") for (const r of hit) {
          const moved = ["content", "title"].some((k) => k in values && JSON.stringify(values[k]) !== JSON.stringify(r[k]));
          Object.assign(r, structuredClone(values), moved ? { updated_at: now() } : {});
        }
        if (op === "delete") for (const r of hit) rows.splice(rows.indexOf(r), 1);
      }
      if (order) hit = [...hit].sort((a, b) => order[1] * String(a[order[0]] ?? "").localeCompare(String(b[order[0]] ?? "")));
      const data = hit.slice(0, max).map((r) => structuredClone(Object.fromEntries(cols.split(",").map((c) => readCol(r, c)))));
      if (one && data.length !== 1) return { data: null, error: one === "must" ? { message: "not one row" } : null };
      if (counted) return { data: head ? null : data, count: hit.length, error: null };
      return { data: one ? data[0] : data, error: null };
    }
    return q;
  }
  // Supabase storage's isValidKey: letters of ASCII, digits and a few signs
  const KEY = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/;
  // The bucket's own row level security: the first folder of a name is its person's id, and nobody else gets there.
  // owner null is the service key, held back by nothing.
  const storageOf = (owner) => ({ from: () => bucket((p) => owner == null || String(p).split("/")[0] === owner) });
  const bucket = (mine) => ({
    // One level of a folder: files with an id, folders without one, as the real one answers.
    list: async (p, { limit = 100, offset = 0, sortBy } = {}) => {
      const i = { op: "list", p, limit, offset }; await H.wait(i); const e = await H.before?.(i); if (e) return { data: null, error: { message: e } };
      const here = new Map();
      for (const f of files.keys()) if (mine(f) && f.startsWith(`${p}/`)) { const [name, ...more] = f.slice(p.length + 1).split("/"); here.set(name, { name, id: more.length ? null : f, metadata: more.length ? null : { size: files.get(f).length }, ...(more.length ? {} : { created_at: born.get(f) }) }); }
      const up = sortBy?.order === "desc" ? -1 : 1, came = [...here.values()];      // (files are held in the order they came)
      const all = sortBy?.column === "created_at" ? (up < 0 ? came.reverse() : came) : came.sort((a, b) => (a.name < b.name ? -1 : 1) * up);
      return { data: all.slice(offset, offset + limit), error: null };
    },
    upload: async (p, buf, o = {}) => { const i = { op: "upload", p, size: buf.length }; await H.wait(i); if (!mine(p)) return { error: { message: "new row violates row-level security policy" } }; if (!KEY.test(p)) return { error: { message: `Invalid key: ${p}` } }; if (o.upsert === false && files.has(p)) return { error: { message: "The resource already exists" } }; const e = await H.before?.(i); if (e) return { error: e.message ? e : { message: e } }; files.set(p, Buffer.from(buf)); born.set(p, new Date(Date.UTC(2026, 0, 1) + born.size).toISOString()); const e2 = await H.after?.(i); return { error: e2 ? { message: e2 } : null }; },
    download: async (p) => { const i = { op: "download", p }; H.gets++; await H.wait(i); const e = await H.before?.(i); if (e) return { data: null, error: { message: e } }; return files.has(p) && mine(p) ? { data: new Blob([files.get(p)]), error: null } : { data: null, error: { message: "not found" } }; },
    remove: async (ps) => { const i = { op: "remove", ps }; await H.wait(i); const e = await H.before?.(i); if (e) return { error: { message: e } }; for (const p of ps) if (mine(p)) files.delete(p); return { error: null }; },
  });
  const rpcOf = (owner) => async (name, { render_id, viewer }) => { const r = rows.find((x) => x.id === render_id && (owner == null || x.owner_id === owner) && !x.deleted_at); if (!r) return { data: null, error: null }; r.opened_at = now(); r.activity = { views: (r.activity?.views || 0) + 1 }; return { data: r.activity, error: null }; };
  return { H, rows, files, calls, client: (owner) => ({ from: () => from(owner), storage: storageOf(owner), rpc: rpcOf(owner) }) };
}


// Hosts over one database, and people who use them.
export function hosted(t) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "or-hosted-"));
  const db = fakeDb();
  const hosts = [];
  const newHost = (opts = {}) => { const h = createHost({ repoRoot: ROOT, tmpRoot: path.join(tmpRoot, String(hosts.length)), ...opts }); hosts.push(h); return h; };
  t.after(async () => { for (const h of hosts) await h.close(); fs.rmSync(tmpRoot, { recursive: true, force: true }); });
  const person = (id) => {
    const ctx = { supabase: db.client(id), user: { id, email: `${id}@example.invalid`, name: id } };
    const call = async (method, url, body, host = hosts[0], more = {}) => {
      const bytes = Buffer.isBuffer(body);
      const r = await host.handle({ method, url, headers: { ...(body ? { "content-type": bytes ? "application/octet-stream" : "application/json" } : {}), ...more }, body: body ? (bytes ? body : Buffer.from(JSON.stringify(body))) : null }, ctx);
      let out = r.body;
      try { out = JSON.parse(r.body.toString()); } catch {}
      return Object.defineProperty({ status: r.status, body: out }, "headers", { value: r.headers });      // (there when asked for)
    };
    return {
      ctx, call,
      make: async (type, title = "Big") => (await call("POST", "/api/artifacts", { type, title })).body.id,
      find: async (q, more = "", host) => (await call("GET", `/api/search?q=${encodeURIComponent(q)}${more}`, null, host)).body,
      async doc(title, markdown) {
        const { id: doc } = (await call("POST", "/api/artifacts", { type: "doc", title })).body;
        const tab = (await call("GET", `/api/artifacts/${doc}/doc/tabs/t1`)).body;
        const put = await call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown, base: tab.hash });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        return doc;
      },
    };
  };
  newHost();
  return { db, newHost, person, tmpRoot, host: () => hosts[0], row: (id) => db.rows.find((r) => r.id === id) };
}
