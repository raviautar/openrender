// Text files from before UTF-8 (viewer/old-letters.js): what an older Excel saves as plain CSV in Japan, China, Korea and
// Russia is read in its own letters, a Western one never is, and one that may have come in wrong is said. Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import { oldLetters, lettersLost } from "../viewer/old-letters.js";
import { decodeText } from "../lib/dash-sources.mjs";
import { decodeText as onThePage } from "../viewer/dash-page.js";
import { startServer } from "./helpers.mjs";

// Bytes in one of these, made by reading every byte and pair of bytes back: Node writes only UTF-8 and Latin-1 itself.
const tables = new Map();
function write(name, text) {
  if (!tables.has(name)) {
    const t = new Map(), d = new TextDecoder(name), one = (bytes) => { const c = d.decode(Uint8Array.from(bytes)); if ([...c].length === 1 && c !== "\ufffd" && !t.has(c)) t.set(c, bytes); };
    for (let i = 0; i < 256; i++) one([i]);
    // (some versions of Node read these as control characters)
    if (name === "windows-1252") [..."€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ"].forEach((c, i) => t.set(c, [0x80 + i]));
    if (!name.startsWith("windows")) for (let i = 0x81; i < 0xff; i++) for (let j = 0x40; j < 0xff; j++) one([i, j]);
    tables.set(name, t);
  }
  return Buffer.from([...text].flatMap((c) => tables.get(name).get(c) || assert.fail(`${c} isn't in ${name}`)));
}

const OLD = {
  shift_jis: ["商品,数量\r\nりんご,12\r\nみかん,7\r\n", "氏名,住所,電話\r\n山田太郎,東京都新宿区西新宿,0312345678\r\n佐藤花子,大阪市北区梅田,0612345678\r\n", "id,name\r\n1,Tokyo\r\n2,カフェ「さくら」\r\n"],
  gbk: ["产品,数量\r\n苹果,12\r\n香蕉,7\r\n", "姓名,城市,金额\r\n王小明,北京,120.50\r\n李华,上海,88\r\n张伟,广州,40\r\n"],
  "euc-kr": ["상품,수량\r\n사과,12\r\n바나나,7\r\n", "이름,도시,금액\r\n김민수,서울,12000\r\n이영희,부산,8000\r\n"],
  "windows-1251": ["Товар;Цена\r\nХлеб ржаной;12,50\r\nМолоко;8,00\r\nЯблоки;5,00\r\n", "Имя;Город\r\nАнна Иванова;Москва\r\nПётр Сидоров;Казань\r\nЮлия;Тверь\r\n", "id;назва\r\n1;Кав'ярня на розі, вул. Нова\r\n2;Хліб і сіль для всієї родини, Львів\r\n"],
};
test("Japanese, Chinese, Korean and Russian files from before UTF-8 are read in their own letters, on the server and on the page", () => {
  for (const [name, texts] of Object.entries(OLD)) for (const t of texts) {
    const b = write(name, t);
    assert.equal(oldLetters(b), name, t);
    assert.equal(decodeText(b), t);
    assert.equal(onThePage(new Uint8Array(b)), t);
    assert.equal(lettersLost(b, t), false);
  }
});

const WEST = ["Café,Prix\r\nCrème brûlée,€ 12.50\r\n“quoted” – dash,3\r\n", "Größe;Straße\r\nÄrzte;Übergröße\r\nÖl;Müllerstraße\r\n", "Ärzte\r\n", "it’s,don’t\r\nAnna’s,“The one”\r\n", "naam,plaats\r\nZoë,Curaçao\r\nJoëlle,’s-Hertogenbosch\r\nén één,geëerd\r\n",
  "nombre,año\r\nPeñíscola,¿Qué?\r\nMuñoz,¡Sí!\r\n", "nome,città\r\nPerché,più\r\nè,à\r\n", "navn,by\r\nSøren Ærø,Århus\r\nBjørn,Tromsø\r\n", "Prénom,Âge\r\nÉlodie,30\r\nHélène,40\r\nFrançois,50\r\n", "nome,ação\r\nJoão,não\r\nMaçã,lições\r\n",
  "Price £5 © 2026 ®\r\n½ cup,¼ tsp\r\n5 m² and 3 m³ at 20 °C\r\n", "ÉÈÊ\r\n", "«Où?» «Là»\r\n",
  "CÓDIGO;DESCRIÇÃO;SITUAÇÃO\r\n1;PRODUÇÃO;ATENÇÃO\r\n", "DESCRIÇÃO;SITUAÇÃO;OBSERVAÇÕES\r\n1;PRODUÇÃO;MAÇÃ\r\n", "SITUAÇÃO DO PEDIDO\r\nPRODUÇÃO\r\n"];
test("a Western European file stays one, whatever its few letters could be elsewhere", () => {
  for (const t of WEST) {
    const b = write("windows-1252", t);
    assert.equal(oldLetters(b), null, t);
    assert.equal(decodeText(b), t);
    if (!t.startsWith("É")) assert.equal(lettersLost(b, t), false, t);
  }
});

test("UTF-8, UTF-16 and plain letters are left alone; a Polish, a Czech and a Greek file are said to have come in wrong", () => {
  for (const t of ["abc,1\r\n", "商品,りんご\r\n", "Łódź,świeże\r\n"]) { const b = Buffer.from(t); assert.equal(oldLetters(Buffer.from("abc")), null); assert.equal(decodeText(b), t); assert.equal(lettersLost(b, t), false, t); }
  const wide = Buffer.from("\ufeff商品,1\r\n", "utf16le");
  assert.equal(lettersLost(wide, decodeText(wide)), false);
  for (const [name, t] of [["windows-1250", "Nazwa;Cena\r\nŁódź;1,50\r\nświeże;2,50\r\n"], ["windows-1253", "Όνομα;Πόλη\r\nΜαρία;Αθήνα\r\nΝίκος;Πάτρα\r\n"], ["windows-1255", "שם;עיר\r\nדוד;חיפה\r\nמרים;ירושלים\r\n"]]) {
    const b = write(name, t);
    assert.equal(oldLetters(b), null, t);
    assert.ok(lettersLost(b, decodeText(b)), t);
  }
});

test("brought in: a Japanese CSV has its words, and a Polish one says that letters may be wrong and what to do", async (t) => {
  const S = await startServer({ watch: false, browser: null });
  t.after(() => S.stop());
  const send = async (file, body) => (await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(file)}`, { method: "POST", body })).json();
  const jp = await send("list.csv", write("shift_jis", OLD.shift_jis[0])), sheet = await (await fetch(`${S.url}/api/artifacts/${jp.id}/sheet`)).json();
  assert.deepEqual(["A1", "A2", "B2"].map((a) => Object.values(sheet.sheets)[0].cells[a].v), ["商品", "りんご", 12]);
  assert.deepEqual(jp.notes, []);
  const pl = await send("ceny.csv", write("windows-1250", "Nazwa;Cena\r\nŁódź;1,50\r\nświeże;2,50\r\n"));
  assert.match(pl.notes.join(" "), /Some letters may have come in wrong.*CSV UTF-8/);
});
