// Who a person is on their pages: their name and photo come back with the comments, their messages carry the photo,
// the hosted site renames them once a request says who's signed in, and the other parts write under the same name.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

const PHOTO = "https://lh3.googleusercontent.com/a/photo=s96-c";

async function j(S, method, p, body) {
  const res = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json();
  assert.ok(res.ok, `${method} ${p}: ${res.status} ${JSON.stringify(out)}`);
  return out;
}

test("a person's name and photo: on the comments read and on each message they write", async () => {
  const S = await startServer({ user: { name: "Ravi Autar", avatar: PHOTO } });
  try {
    const a = await j(S, "POST", "/api/artifacts", { type: "design", title: "Faces" });
    const r = await j(S, "GET", `/api/artifacts/${a.id}/comments`);
    assert.deepEqual(r.user, { name: "Ravi Autar", kind: "person", avatar: PHOTO });
    const t = await j(S, "POST", `/api/artifacts/${a.id}/comments`, { text: "Hi", anchor: { x: 1, y: 2 } });
    assert.equal(t.messages[0].author.avatar, PHOTO);
    assert.equal(t.messages[0].author.name, "Ravi Autar");
    const t2 = await j(S, "POST", `/api/artifacts/${a.id}/comments/${t.id}/messages`, { text: "Sure", as: "agent", name: "Claude" });
    assert.equal(t2.messages[1].author.avatar, undefined, "an agent has no photo");
  } finally { await S.stop(); }
});

test("no photo, or one that isn't https: the name alone", async () => {
  const S = await startServer({ user: { name: "Ravi", avatar: "javascript:alert(1)" } });
  try {
    const a = await j(S, "POST", "/api/artifacts", { type: "doc", title: "Faces" });
    const r = await j(S, "GET", `/api/artifacts/${a.id}/comments`);
    assert.deepEqual(r.user, { name: "Ravi", kind: "person" });
  } finally { await S.stop(); }
});

test("setUser: an app made as 'You' takes the signed-in name and photo, and versions write under it too", async () => {
  const S = await startServer({ user: "You" });
  try {
    const a = await j(S, "POST", "/api/artifacts", { type: "doc", title: "Faces" });
    S.app.comments.setUser({ name: "Ravi Autar", avatar: PHOTO });
    const r = await j(S, "GET", `/api/artifacts/${a.id}/comments`);
    assert.equal(r.user.name, "Ravi Autar");
    assert.equal(r.user.avatar, PHOTO);
    for (const m of [S.app.docs, S.app.sheets, S.app.dash, S.app.ds, S.app.versions]) assert.equal(m.person.name, "Ravi Autar");
    S.app.comments.setUser({ name: "  " });   // a request that doesn't know them changes nothing
    assert.equal(S.app.comments.user.name, "Ravi Autar");
    S.app.comments.setUser({ name: "Ravi Autar", avatar: null });   // the photo taken off the account
    assert.equal((await j(S, "GET", `/api/artifacts/${a.id}/comments`)).user.avatar, undefined);
  } finally { await S.stop(); }
});
