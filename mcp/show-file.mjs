// A file as an agent reads it: text as it is, a picture as a picture, other bytes as base64 while they are few.

import { isUtf8 } from "node:buffer";

// {text, note} or {content}, as a tool answers. note: the line that goes with it (its base). more: what saves a big one.
export function shown(buf, note, more = "export_artifact saves the whole artifact as files") {
  // Text that isn't UTF-8 would come back changed: as bytes, like a picture.
  if (!buf.includes(0) && isUtf8(buf)) return { text: buf.toString("utf8"), note };
  // A picture is shown, not spelled out: its bytes as text would fill a chat and say nothing.
  // (By its first bytes: one that isn't what its name says would make the chat refuse the whole answer.)
  const kind = buf.length < 64 ? null : buf.readUInt32BE(0) === 0x89504e47 ? "png" : buf.readUInt16BE(0) === 0xffd8 ? "jpeg" : /^GIF8/.test(buf.toString("latin1", 0, 4)) ? "gif" : /^RIFF....WEBP/s.test(buf.toString("latin1", 0, 12)) ? "webp" : null;
  if (kind && buf.length <= 4 << 20) return { content: [{ type: "image", data: buf.toString("base64"), mimeType: `image/${kind}` }, { type: "text", text: `(a picture, ${buf.length} bytes)` }, { type: "text", text: note }] };
  if (buf.length > 64 << 10) return { text: `(binary, ${buf.length} bytes: too much to read here; ${more})`, note };
  return { text: `(binary, ${buf.length} bytes, base64)\n${buf.toString("base64")}`, note };
}
