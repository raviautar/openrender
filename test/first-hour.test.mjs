// The first hour of somebody new on the hosted site: a chat nobody reads yet says where to connect an agent, an agent
// without a shell says where a file can be dropped, the list is where renders are found again, and a doc's line in it
// shows its words, not its Markdown.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { uploadAddress } from "../mcp/upload.mjs";
import { readSkill } from "../mcp/skill-tool.mjs";

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test("a doc's line in Your renders is its words, without the marks of its Markdown", async (t) => {
  const w = hosted(t), a = w.person("ann");
  const id = await a.doc("Garden day", "Saturday 13 March, **10:00 to 14:00**, outside [number 7]{bg=yellow}, see [the map](https://example.test).\n\nAll welcome.\n");
  // (the database makes this line of the doc's first one, as it stands in the file)
  w.row(id).summary = "Saturday 13 March, **10:00 to 14:00**, outside [number 7]{bg=yellow}, see [the map](https://example.test).";
  const shown = async () => (await w.newHost().list(a.ctx.supabase, a.ctx.user)).find((x) => x.id === id).summary;
  assert.ok(w.row(id).card?.preview?.lines?.length, "it has a card");
  assert.equal(await shown(), "Saturday 13 March, 10:00 to 14:00, outside number 7, see the map.");
  w.row(id).card.preview.lines = [];      // a card without lines
  assert.equal(await shown(), "Saturday 13 March, 10:00 to 14:00, outside number 7, see the map.");
  for (const [md, words] of [["The plan for May {style=subtitle}", "The plan for May"], ["All welcome {align=center spacing=1.5}", "All welcome"], ["Set {x=1} first", "Set {x=1} first"]]) { w.row(id).summary = md; assert.equal(await shown(), words); }
});

test("a file from the computer: the command, and where the user can drop it when the agent can't run one", async () => {
  const client = { call: async () => ({ minutes: 10, max: 4 << 20, pass: "a.b.1.Y29zdHMuY3N2.x" }) }, link = (p) => `https://site.example${p}`;
  const whole = await uploadAddress(client, link, "~/Downloads/costs.csv", "import_file with");
  assert.match(whole, /can't run commands, ask the user to drop costs\.csv on https:\/\/site\.example\/renders, or pick it there with New, Import files/);
  assert.match(await uploadAddress(client, link, "logo.png", 'write_file with id, path: "assets/logo.png" and'), /ask the user to drop logo\.png on the open page\./);
  assert.match(readSkill({ name: "docs" }, Error), /all of the user's renders are in Your renders \(\/renders on the site\), on any phone or computer/);
});

test("the chat of somebody without an agent says nobody reads it yet, with the way to connect one; with one, as before", async () => {
  const { document } = makeWindow();
  let tokens = [], onHosted = true, focus = null;
  Object.assign(globalThis, {
    document, window: { addEventListener: (k, fn) => { if (k === "focus") focus = fn; } }, location: { hash: "", origin: "http://x", pathname: "/a/x", search: "" }, history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }), setInterval: () => 0,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (url) => ({ ok: true, status: 200, json: async () => (url === "/api/info" ? { hosted: onHosted } : url === "/api/tokens" ? { tokens } : {}) }),
  });
  document.body.innerHTML = '<button id="chat-btn"></button>';
  Object.assign(Object.getPrototypeOf(document.body), { focus() {}, setSelectionRange() {} });
  const { initChat } = await import("../viewer/chat.js");
  const said = [], threads = { state: { id: "x" }, chats: () => said, subscribe() {}, load: async () => {} };
  const chat = initChat(threads, { title: () => "costs" }), log = () => document.querySelector(".chat-log").innerHTML;
  chat.open(); await wait(20);
  assert.match(log(), /No agent is connected to your account yet, so nobody reads this\. <a href="\/connect"/);
  said.push({ id: "t", messages: [{ id: "m", at: "2026-12-25T13:00:00Z", text: "Add a row", author: { kind: "person", name: "Noor" } }] });
  tokens = [{ id: "k" }]; focus(); await wait(20);      // back from Connect
  assert.match(log(), /Waiting for your agent\. It reads this when you tell it/);
  assert.doesNotMatch(log(), /href="\/connect"/);
});
