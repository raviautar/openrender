// What a kept file is, told from its bytes and never from what its sender says (lib/file-kind.mjs), and its name as data.

import test from "node:test";
import assert from "node:assert/strict";
import { kindOf, cleanName } from "../lib/file-kind.mjs";

const b = (...parts) => Buffer.concat(parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))));
const pad = [0, 0, 0, 0, 1, 2, 3, 0];
const type = (head, name = "x") => kindOf(head, name).type;

test("pictures, documents, sound and video by their first bytes, whatever the name says", () => {
  const ftyp = (brand, more = "") => b([0, 0, 0, 24], "ftyp", brand, [0, 0, 0, 0], more, pad);
  for (const [head, want, picture] of [
    [b("\x89PNG\r\n\x1a\n", pad), "image/png", true], [b("\xff\xd8\xff\xe0", pad), "image/jpeg", true], [b("GIF89a", pad), "image/gif", true],
    [b("RIFF", pad.slice(0, 4), "WEBPVP8 "), "image/webp", true], [ftyp("avif"), "image/avif", true], [ftyp("mif1", "mif1avif"), "image/avif", true],
    [ftyp("heic"), "image/heic", true], [ftyp("mif1", "mif1heic"), "image/heic", true],
    [b("%PDF-1.7\n"), "application/pdf", false], [b("PK\x03\x04", pad), "application/zip", false],
    [ftyp("isom"), "video/mp4", false], [ftyp("qt  "), "video/quicktime", false], [ftyp("M4A "), "audio/mp4", false],
    [b("\x1a\x45\xdf\xa3", pad), "video/webm", false], [b("ID3\x04\x00", pad), "audio/mpeg", false], [b("\xff\xfb\x90\x00", pad), "audio/mpeg", false],
    [b("RIFF", pad.slice(0, 4), "WAVEfmt "), "audio/wav", false], [b("OggS", pad), "audio/ogg", false], [b("fLaC", pad), "audio/flac", false],
  ]) for (const name of ["x", "page.html", "notes.txt", "a.docx.png"]) assert.deepEqual(kindOf(head, name), { type: want, picture }, `${want} as ${name}`);
});

test("an Office file is a zip with that ending; sound and video go by the ending only on bytes that aren't text", () => {
  const zip = b("PK\x03\x04", pad), other = b([0, 1, 2, 3], pad);
  assert.equal(type(zip, "Report.DOCX"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(type(zip, "a.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(type(zip, "a.pptx"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(type(b("not a zip"), "a.docx"), "text/plain");
  assert.equal(type(other, "a.docx"), "application/octet-stream");
  assert.equal(type(other, "clip.mov"), "video/quicktime");
  assert.equal(type(other, "song.mp3"), "audio/mpeg");
  assert.equal(type(b("<script>1</script>"), "clip.mp4"), "text/plain");
  assert.equal(type(other, "x.html"), "application/octet-stream");
});

test("text: a page and a script are plain text, an SVG only when its first element is one", () => {
  assert.equal(type(b("<!doctype html><script>alert(1)</script>"), "photo.png"), "text/plain");
  for (const name of ["x.html", "x.js", "x.xhtml", "x.xml"]) assert.equal(type(b("<html xmlns='http://www.w3.org/1999/xhtml'/>"), name), "text/plain", name);
  assert.equal(type(b("a,b\n1,2"), "p.csv"), "text/csv");
  assert.equal(type(b("{}"), "p.JSON"), "application/json");
  assert.equal(type(b("# Hi"), "p.md"), "text/markdown");
  assert.equal(type(b("caf\xe9"), "p.txt"), "text/plain", "it needn't be UTF-8");
  assert.equal(type(b("\xff\xfeh\0i\0"), "p.csv"), "text/csv", "UTF-16 says so at the start");
  assert.equal(type(b("a\0b"), "p.txt"), "application/octet-stream");
  for (const s of ["<svg/>", "\xef\xbb\xbf <?xml version='1.0'?>\n<!-- <html> --><!DOCTYPE svg PUBLIC 'a' 'b' [ <!ENTITY x 'y'> ]>\n<svg xmlns='x'>", "<svg\n>"]) assert.deepEqual(kindOf(b(s), "x.txt"), { type: "image/svg+xml", picture: false }, s);
  for (const s of ["<html><svg/></html>", "<!-- <svg> ", "<svgx>", "svg", "<?xml <svg>", "<!DOCTYPE svg [ <svg>"]) assert.equal(type(b(s), "x.svg"), "text/plain", s);
  const t = Date.now();
  type(Buffer.from("<!--".repeat(16000)), "x");
  type(Buffer.from(" ".repeat(65000)), "x");
  assert.ok(Date.now() - t < 500);
});

test("a name is data: no path, no hidden file, nothing that turns the words around, at most 120 characters", () => {
  assert.equal(cleanName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(cleanName("C:\\temp\\a.txt"), "C__temp_a.txt");
  assert.equal(cleanName("...hidden"), "hidden");
  assert.equal(cleanName("a\u202Egnp.exe\u0000\n\u200B"), "agnp.exe");
  assert.equal(cleanName("e\u0301.txt"), "\u00e9.txt");
  for (const n of ["", "   ", "..", null, undefined, "\u202e"]) assert.equal(cleanName(n), "file", JSON.stringify(n));
  const long = cleanName(`${"😀".repeat(300)}.jpeg`);
  assert.equal([...long].length, 120);
  assert.ok(long.endsWith("😀.jpeg") && long.isWellFormed());
  assert.equal([...cleanName(`a.${"b".repeat(300)}`)].length, 120);
  assert.ok(cleanName("\ud800x").isWellFormed());
});
