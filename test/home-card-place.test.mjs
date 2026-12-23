// A card says which folder it is in (quietly, in the line under its name), and a rename doesn't move it: the card
// stays under the pointer. A real change to it afterwards puts it back in its place by time.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openHome, until, button, ev } from "./home-harness.mjs";

let P;
before(async () => {
  P = await openHome("/", async (call) => {
    const made = [];
    for (const t of ["Oldest", "Middle", "Newest"]) { made.push(await call("POST", "/api/artifacts", { type: "doc", title: t })); await new Promise((r) => setTimeout(r, 15)); }
    return made;
  });
  await until(() => P.titles().length === 4, "the list");
});
after(() => P.stop());

const card = (t) => P.$$("#results .card").find((c) => c.querySelector(".card-title")?.textContent === t);
const meta = (t) => card(t).querySelector(".meta-text").textContent;
const fire = (e) => P.W.es.forEach((x) => x.onmessage?.({ data: JSON.stringify(e) }));

test("after a move, the card in All renders names its folder; in the folder itself it doesn't", async () => {
  const f = await P.call("POST", "/api/folders", { name: "Garden" });
  fire({ type: "folders" });
  await until(() => P.$$("#folder-list a").length === 1, "the folder");
  assert.doesNotMatch(meta("Middle"), /Garden/);
  P.click(card("Middle").querySelector(".more"));
  P.click(button(P.$(".menu"), "Move to folder"));
  P.click(P.$(`dialog.pick-folder [data-pick="${f.id}"]`));
  await until(() => /Garden/.test(meta("Middle")), "the folder on the card");
  assert.match(meta("Middle"), /^Doc · Garden · /);
  P.click(P.$("#folder-list a"));
  await until(() => P.titles().length === 1, "the folder's page");
  assert.doesNotMatch(meta("Middle"), /Garden/);
  P.click(P.$("#side-home"));
  await until(() => P.titles().length === 4, "home");
});

test("a rename keeps the card where it is; a real change later moves it by time again", async () => {
  const order = P.titles();
  const t = order[2];
  P.click(card(t).querySelector(".more"));
  P.click(button(P.$(".menu"), "Rename"));
  const input = P.$("#results .rename-input");
  input.value = "Renamed here";
  input.dispatchEvent(ev("keydown", { key: "Enter" }));
  await until(() => P.titles().includes("Renamed here"), "the new name");
  fire({ type: "changed" });
  await new Promise((r) => setTimeout(r, 400));
  const id = P.W.made.find((a) => a.title === t).id;
  assert.equal((await P.call("GET", `/api/artifacts/${id}`)).title, "Renamed here");
  assert.deepEqual(P.titles(), order.map((x) => (x === t ? "Renamed here" : x)), "nothing moved");
  // An edit a while after the rename is a change like any other: it goes first.
  await new Promise((r) => setTimeout(r, 2100));
  await P.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Now with words" });
  fire({ type: "changed" });
  await until(() => P.titles()[0] === "Renamed here", "first after a real edit");
});

test("deleting a folder with a folder inside says where that one goes, not that it's empty", async () => {
  const outer = await P.call("POST", "/api/folders", { name: "Outer" });
  await P.call("POST", "/api/folders", { name: "Inner", parent: outer.id });
  fire({ type: "folders" });
  await until(() => P.$$("#folder-list a").some((a) => a.textContent === "Inner"), "the folders");
  P.click(P.$(`[data-folder-more="${outer.id}"]`));
  P.click(button(P.$(".menu"), "Delete folder"));
  const d = P.$("dialog.oa-dialog");
  assert.match(d.textContent, /No render is deleted: the folder “Inner” inside it goes back to Renders\./);
  P.click(button(d, "Cancel"));
});
