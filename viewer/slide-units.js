// OpenRender: a slide's lines, as a PowerPoint of it has them: each element that holds words and only words (its own,
// and inline ones: a bold word, a link, a line break), in the page's order: a heading, a paragraph, a list item, a table
// cell. Used where a PowerPoint that came back is compared with the slide (lib/deck-back.mjs, viewer/deck-back.js): to
// count whole lines (not words found anywhere on the slide), and to know the lines before and after one.
//
//   units(text) -> [{n: node, path, words}]     words: its words, entities read, spaces as one
//   wordsOf(node, text), readText(s)              the same for any element; a text's entities read
//   alike(a, b) -> 0..1                           how alike two lines are (their letters in common, in order)

import * as B from "./board-source.js";

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// the named characters a page or an editor writes (é as &eacute;, a no-break space as &nbsp;), and numbered ones
const NAMED = "AElig:198,Aacute:193,Acirc:194,Agrave:192,Aring:197,Atilde:195,Auml:196,Ccedil:199,Dagger:8225,ETH:208,Eacute:201,Ecirc:202,Egrave:200,Euml:203,Iacute:205,Icirc:206,Igrave:204,Iuml:207,Ntilde:209,OElig:338,Oacute:211,Ocirc:212,Ograve:210,Oslash:216,Otilde:213,Ouml:214,Prime:8243,Scaron:352,THORN:222,Uacute:218,Ucirc:219,Ugrave:217,Uuml:220,Yacute:221,aacute:225,acirc:226,acute:180,aelig:230,agrave:224,aring:229,asymp:8776,atilde:227,auml:228,bdquo:8222,brvbar:166,bull:8226,ccedil:231,cedil:184,cent:162,circ:710,copy:169,curren:164,dagger:8224,darr:8595,deg:176,divide:247,eacute:233,ecirc:234,egrave:232,emsp:8195,ensp:8194,eth:240,euml:235,euro:8364,fnof:402,frac12:189,frac14:188,frac34:190,ge:8805,harr:8596,hellip:8230,iacute:237,icirc:238,iexcl:161,igrave:236,infin:8734,iquest:191,iuml:239,laquo:171,larr:8592,ldquo:8220,le:8804,lrm:8206,lsquo:8216,macr:175,mdash:8212,micro:181,middot:183,minus:8722,nbsp:160,ndash:8211,ne:8800,not:172,ntilde:241,oacute:243,ocirc:244,oelig:339,ograve:242,ordf:170,ordm:186,oslash:248,otilde:245,ouml:246,para:182,permil:8240,plusmn:177,pound:163,prime:8242,raquo:187,rarr:8594,rdquo:8221,reg:174,rlm:8207,rsquo:8217,sbquo:8218,scaron:353,sect:167,shy:173,sup1:185,sup2:178,sup3:179,szlig:223,thinsp:8201,thorn:254,tilde:732,times:215,trade:8482,uacute:250,uarr:8593,ucirc:251,ugrave:249,uml:168,uuml:252,yacute:253,yen:165,yuml:255,zwj:8205,zwnj:8204";
let named = null;
export function readText(v) {
  named ||= new Map(NAMED.split(",").map((x) => { const [k, c] = x.split(":"); return [k, String.fromCodePoint(+c)]; }).concat([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"]]));
  return String(v ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+[0-9]*);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return named.get(e) ?? named.get(e.toLowerCase()) ?? m;
  });
}
export const wordsOf = (node, text) => clean(readText(B.textOf(node, text)));

export function units(text) {
  const root = B.parse(text), body = B.nodeAt(root, []), out = [];
  const walk = (n, path, inside) => B.kids(n).forEach((k, i) => {
    const p = path.concat(i);
    if (B.SKIP.has(k.tag) || k.tag === "svg") return;
    const line = !inside && B.isInline(k);
    if (line) { const words = wordsOf(k, text); if (words) out.push({ n: k, path: p, words }); }
    walk(k, p, inside || line);
  });
  if (body) walk(body, [], false);
  return out;
}

export function alike(a, b) {
  if (a === b) return 1;
  a = String(a ?? "").slice(0, 300); b = String(b ?? "").slice(0, 300);
  if (!a.length || !b.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = [0];
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}
