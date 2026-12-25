// A colleague's file handed to an agent on the hosted site: import_file gives an address to send it to with curl (once,
// ten minutes, this person only, at most 4 MB: site/lib/supabase/upload-pass.mjs), and the next import_file takes it in
// as if he had dropped it. Made-up content (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/no-supabase-js.mjs";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { inWord, MD } from "./fixtures/in-word.mjs";
import { makeUploadPass, receiveUpload, UPLOAD_MAX } from "../site/lib/supabase/upload-pass.mjs";

const { createMcp } = await import("../site/lib/supabase/agent.mjs");
const call = async (mcp, ctx, name, args) => { const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx)).json; return { error: !!(r.error || r.result.isError), text: r.error?.message || r.result.content.map((c) => c.text).join("\n") }; };

function setup(t) {
  const had = process.env.SUPABASE_SERVICE_ROLE_KEY, talk = process.env.OPENRENDER_TALK_SECRET;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-made-up";
  delete process.env.OPENRENDER_TALK_SECRET;
  t.after(() => { had == null ? delete process.env.SUPABASE_SERVICE_ROLE_KEY : (process.env.SUPABASE_SERVICE_ROLE_KEY = had); if (talk != null) process.env.OPENRENDER_TALK_SECRET = talk; });
  const w = hosted(t), ann = w.person("ann"), service = w.db.client(null).storage.from("render-assets");
  const mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "e".repeat(16) } };
  // What curl does: the file to the address (app/api/files/[pass]/route.ts, with the service's storage).
  const curl = (pass, buf, o = {}) => receiveUpload({ secret: "service-made-up", pass, length: buf.length, chunks: [buf], put: (key, b) => service.upload(key, b, { upsert: false }), ...o });
  return { w, ann, mcp, ctx, curl, agent: (name, args) => call(mcp, ctx, name, args) };
}
// the pass, from the command's header: curl -sS -T '<file>' -H 'x-openrender-pass: <pass>' 'https://site.example/api/files'
const addressIn = (text) => /-H 'x-openrender-pass: ([^']+)' 'https:\/\/site\.example\/api\/files'/.exec(text)?.[1];

test("a doc's Word file come back from a colleague, handed to the agent: an address, curl, and it lands on the doc", async (t) => {
  const { w, ann, curl, agent } = setup(t);
  const id = await ann.doc("Second spot", MD), out = (await ann.call("GET", `/api/artifacts/${id}/doc/export?format=docx`)).body;
  const count = (await ann.call("GET", "/api/artifacts")).body.length, rev = w.row(id).rev;
  const give = await agent("import_file", { path: "/Users/someone/Downloads/Second spot (Mila).docx" });
  assert.ok(!give.error, give.text);
  const address = addressIn(give.text);
  assert.ok(address, give.text);
  assert.match(give.text, /curl -sS -T '\/Users\/someone\/Downloads\/Second spot \(Mila\)\.docx' -H 'x-openrender-pass: [^']+' 'https:\/\/site\.example\/api\/files'/);
  assert.doesNotMatch(give.text, /api\/files\/[^']/, "the pass isn't in the address");
  assert.match(give.text, /once, within 10 minutes \(at most 4 MB\)/);
  // An agent whose network lets nothing out left the site and drew the poster by hand.
  assert.match(give.text, /If your network doesn't let it out, stay here[^\n]* ask the user to drop [^\n]+ on the open page\.$/);
  // Taken before it was sent: says so.
  assert.match((await agent("import_file", { upload: address })).text, /Nothing was sent with that pass yet: run the curl command first/);
  const sent = await curl(address, inWord(out));
  assert.equal(sent.status, 200, sent.text);
  assert.match(sent.text, /Now call import_file with upload: this same pass/);
  const r = await agent("import_file", { upload: address });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /came back onto "Second spot"/);
  assert.match(r.text, /1 tracked change/);
  assert.equal((await ann.call("GET", "/api/artifacts")).body.length, count, "not a second one");
  assert.ok(w.row(id).rev > rev, "kept in its row");
  // Used: both ways say so.
  assert.match((await agent("import_file", { upload: address })).text, /That pass was used already/);
  const again = await curl(address, inWord(out));
  assert.equal(again.status, 409);
  assert.match(again.text, /Don't import with this pass/);
});

test("a wrong, somebody else's, old or too big: each says so; a file not from here comes in as a new one", async (t) => {
  const { w, ann, curl, agent } = setup(t);
  const address = addressIn((await agent("import_file", { name: "notes.md" })).text);
  const wrong = address.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  assert.equal((await curl("", Buffer.from("x"))).status, 404, "no pass");
  assert.equal((await curl(wrong, Buffer.from("x"))).status, 404);
  assert.match((await agent("import_file", { upload: wrong })).text, /isn't one this site gave you/);
  // Somebody else's address isn't hers.
  const bob = w.person("bob"), mine = makeUploadPass("service-made-up", bob.ctx.user.id, "x.md").pass;
  assert.match((await agent("import_file", { upload: mine })).text, /isn't one this site gave you/);
  // Old: the address ran out.
  const old = makeUploadPass("service-made-up", ann.ctx.user.id, "x.md", Date.now() - 11 * 60000).pass;
  const late = await curl(old, Buffer.from("# x\n"));
  assert.equal(late.status, 410);
  assert.match(late.text, /was for 10 minutes and has run out/);
  // A long name, in letters of more than one byte: still a pass the site takes.
  const long = makeUploadPass("service-made-up", ann.ctx.user.id, "計画".repeat(60) + ".md").pass;
  assert.equal((await curl(long, Buffer.from("# x\n"))).status, 200);
  // Too big: said by its length, and by what came.
  assert.equal((await curl(address, Buffer.alloc(10), { length: UPLOAD_MAX + 1 })).status, 413);
  assert.equal((await curl(address, Buffer.alloc(UPLOAD_MAX + 1), { length: 0 })).status, 413);
  assert.equal((await curl(address, Buffer.alloc(0))).status, 400);
  // A file of somebody else's own: a new doc.
  const count = (await ann.call("GET", "/api/artifacts")).body.length;
  assert.equal((await curl(address, Buffer.from("# Opening hours\n\nNine to five.\n"))).status, 200);
  const r = await agent("import_file", { upload: address, title: "Hours" });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /Made the doc "Hours"/);
  assert.equal((await ann.call("GET", "/api/artifacts")).body.length, count + 1);
  // A type it doesn't take: no address given.
  assert.ok((await agent("import_file", { name: "plan.key" })).error);
});

test("a picture for a design: the same address, then write_file takes it", async (t) => {
  const { ann, curl, agent } = setup(t);
  const id = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Poster" })).body.id;
  const give = await agent("import_file", { name: "logo.png" });
  assert.match(give.text, /Then call write_file with id, path: "assets\/logo\.png" and upload: "[^"]+"\./);
  const address = addressIn(give.text), png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
  const sent = await curl(address, png);
  assert.match(sent.text, /Now call write_file with id, path and upload: this same pass/);
  const r = await agent("write_file", { id, path: "assets/logo.png", upload: address });
  assert.ok(!r.error, r.text);
  assert.deepEqual((await ann.call("GET", `/api/artifacts/${id}/files/assets/logo.png`)).body, png);
  assert.match((await agent("write_file", { id, path: "assets/logo2.png", upload: address })).text, /used already/);
});

test("at most 10 files wait at once for a person; a broken pass is a plain no", async (t) => {
  const { ann, curl, agent, w } = setup(t);
  for (let k = 0; k < 10; k++) assert.equal((await curl(addressIn((await agent("import_file", { name: `n${k}.md` })).text), Buffer.from("# x\n"))).status, 200);
  const more = await agent("import_file", { name: "eleven.md" });
  assert.ok(more.error, more.text);
  assert.match(more.text, /10 files sent in the last 10 minutes wait to come in/);
  assert.equal((await ann.call("GET", "/api/uploads/%E0%A4%A")).status, 404);
});

test("passes asked for first and sent later: the eleventh send waits, counted where the files land; a folder that can't be read takes nothing", async (t) => {
  const { curl, agent, w } = setup(t);
  const service = w.db.client(null).storage.from("render-assets");
  const waiting = async (folder) => { const { data, error } = await service.list(folder, { limit: 100 }); return error ? null : data.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 1) })); };
  const passes = [];
  for (let k = 0; k < 11; k++) passes.push(addressIn((await agent("import_file", { name: `n${k}.md` })).text));
  assert.ok(passes.every(Boolean), "eleven passes, nothing sent yet");
  for (let k = 0; k < 10; k++) assert.equal((await curl(passes[k], Buffer.from("# x\n"), { waiting })).status, 200);
  const eleventh = await curl(passes[10], Buffer.from("# x\n"), { waiting });
  assert.equal(eleventh.status, 429, eleventh.text);
  assert.match(eleventh.text, /10 files sent wait to come in/);
  assert.equal((await curl(passes[10], Buffer.from("# x\n"), { waiting: async () => null })).status, 503, "fails closed");
});

test("eleven sent side by side, each slowly: all counted before any landed, and still only ten stay", async (t) => {
  const { curl, agent, w, ann } = setup(t);
  const service = w.db.client(null).storage.from("render-assets");
  const waiting = async (folder) => { const { data, error } = await service.list(folder, { limit: 100 }); return error ? null : data.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 1) })); };
  const remove = (key) => service.remove([key]);
  const passes = [];
  for (let k = 0; k < 11; k++) passes.push(addressIn((await agent("import_file", { name: `s${k}.md` })).text));
  let go; const gate = new Promise((r) => { go = r; });
  async function* slow() { await gate; yield Buffer.from("# x\n"); }
  const sends = passes.map((p) => curl(p, Buffer.from("# x\n"), { waiting, remove, chunks: slow() }));
  await new Promise((r) => setTimeout(r, 50));   // every one has counted, none has landed
  go();
  const got = await Promise.all(sends);
  assert.equal(got.filter((x) => x.status === 200).length, 10, got.map((x) => x.status).join(","));
  assert.equal(got.filter((x) => x.status === 429).length, 1);
  const kept = (await waiting(`${ann.ctx.user.id}/.incoming`)).filter((f) => f.size > 0);
  assert.equal(kept.length, 10, "the one past ten was taken back out");
});

test("eleven sent side by side that land last pass first: the first ten to come in stay, whatever their passes' order", async (t) => {
  const { curl, agent, w, ann } = setup(t);
  const service = w.db.client(null).storage.from("render-assets");
  // as app/api/files/route.ts lists them, with when each came in
  const waiting = async (folder) => { const { data, error } = await service.list(folder, { limit: 100 }); return error ? null : data.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 1), at: Date.parse(f.created_at || "") })); };
  const remove = (key) => service.remove([key]);
  const passes = [];
  for (let k = 0; k < 11; k++) passes.push(addressIn((await agent("import_file", { name: `r${k}.md` })).text));
  const gates = passes.map(() => { let go; const p = new Promise((r) => { go = r; }); return { p, go }; });
  const sends = passes.map((p, k) => curl(p, Buffer.from("# x\n"), { waiting, remove, chunks: (async function* () { await gates[k].p; yield Buffer.from("# x\n"); })() }));
  await new Promise((r) => setTimeout(r, 50));   // every one has counted, none has landed
  const got = [];
  for (let k = 10; k >= 0; k--) { gates[k].go(); got[k] = await sends[k]; }   // the latest pass lands first
  assert.deepEqual(got.map((x) => x.status), [429, ...Array(10).fill(200)], "the one that came in last is taken back out");
  assert.equal((await waiting(`${ann.ctx.user.id}/.incoming`)).filter((f) => f.size > 0).length, 10);
});

test("a file past ten that can't be taken back out says to send it again, not that it waits", async (t) => {
  const { curl, agent, w } = setup(t);
  const service = w.db.client(null).storage.from("render-assets");
  const waiting = async (folder) => { const { data } = await service.list(folder, { limit: 100 }); return data.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 1), at: Date.parse(f.created_at || "") })); };
  const passes = [];
  for (let k = 0; k < 11; k++) passes.push(addressIn((await agent("import_file", { name: `f${k}.md` })).text));
  for (let k = 0; k < 10; k++) assert.equal((await curl(passes[k], Buffer.from("# x\n"))).status, 200);
  // the eleventh's count before it comes in reads a folder that seems empty, the count after it doesn't
  let first = true;
  const r = await curl(passes[10], Buffer.from("# x\n"), { waiting: async (f) => (first ? ((first = false), []) : waiting(f)), remove: async () => ({ error: { message: "down" } }) });
  assert.equal(r.status, 503, r.text);
});
