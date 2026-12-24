// An animation's shape copied with ⌘C and pasted with ⌘V, a step for Undo; words copied elsewhere since aren't
// pasted as the shape. A real Chrome, real mouse, keys and clipboard (test/journey-kit.mjs).
import { test } from "node:test";
import { journey, skip } from "./journey-kit.mjs";

const MOTION = { size: [1920, 1080], fps: 30, scenes: [{ id: "a", length: 4, elements: [
  { id: "title", type: "text", text: "Fresh bread", x: 960, y: 540, size: 140 },
  { id: "dot", type: "shape", shape: "ellipse", x: 300, y: 300, w: 200, h: 200, fill: "#ff8a3d" }] }] };

test("an animation's shape is copied and pasted with ⌘C and ⌘V", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Copy motion" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: MOTION }, "PUT");
    const els = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes[0].elements;
    const onPicture = async (x, y) => J.run(`(() => { const r = document.querySelector(".mo-paper").getBoundingClientRect(); return [r.left + ${x} / 1920 * r.width, r.top + ${y} / 1080 * r.height]; })()`);
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");

    await J.clickAt(await onPicture(300, 300));
    await J.until(`document.querySelector(".mo-props")?.textContent.startsWith("Dot")`, "a click on the shape picks it");
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    const l = await J.server(els, (l) => l.length === 3, "⌘V pastes the copied shape");
    const copy = l.find((e) => e.id !== "dot" && e.id !== "title");
    if (copy.shape !== "ellipse" || copy.x <= 300) throw new Error(`the copy is the shape, a little moved: ${JSON.stringify(copy)}`);
    await J.key("meta+v");
    await J.server(els, (l) => l.length === 4, "and again");
    await J.key("meta+z");
    await J.key("meta+z");
    await J.server(els, (l) => l.length === 2, "each paste is one Undo");

    // words copied elsewhere since: not the shape
    await J.clipboard({ text: "Something else" });
    await J.paste();
    await J.wait(600);
    const after = await els();
    if (after.length !== 2) throw new Error(`words copied elsewhere pasted a shape: ${after.length}`);
  });
});

test("an animation's scene is copied with ⌘C and pasted with ⌘V right after the scene shown, one Undo", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "motion", title: "Copy scenes" });
    await J.call(`/api/artifacts/${a.id}/motion`, { motion: { ...MOTION, scenes: [MOTION.scenes[0], { id: "b", name: "Closing", length: 3, elements: [] }] } }, "PUT");
    const scenes = async () => (await J.call(`/api/artifacts/${a.id}/motion`)).motion.scenes;
    await J.open(a.url);
    await J.until(`!!document.querySelector(".mo-paper") && document.querySelectorAll(".mo-time .mt-row").length > 0`, "the animation is shown");
    // the first scene's bar on the timeline, clicked: the scene is picked
    await J.click(`document.querySelector('.mo-time [data-scene="a"]')`, "the first scene on the timeline");
    await J.until(`/^Scene/.test(document.querySelector(".mo-props")?.textContent || "")`, "the scene is picked");
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    const l = await J.server(scenes, (l) => l.length === 3, "⌘V pastes a copy of the scene");
    if (l[1].id === "a" || l[1].id === "b" || l[1].elements.length !== 2 || l[2].id !== "b") throw new Error(`the copy is right after the scene, with its things: ${JSON.stringify(l.map((s) => [s.id, s.elements.length]))}`);
    await J.key("meta+z");
    await J.server(scenes, (l) => l.length === 2, "one Undo takes it back");
  });
});
