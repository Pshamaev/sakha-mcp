// Пары «верная форма Википедии с якутскими буквами -> словарное написание», где
// движок букв бота меняет одно слово на другое. Для проверки носителем (задания /tasks).
// npx tsx eval/disputed-pairs.ts > docs/disputed-pairs.json
import { getStore, wordWeight } from "../src/data.js";
import { foldSakhaKeyboard } from "../src/fix.js";

const { forms, keyboard } = getStore();
const out: unknown[] = [];
for (const [a, row] of Object.entries(forms)) {
  if (row[8] !== 1 || row[7] !== "agreed" || !/[ҕҥһөү]/.test(a)) continue;
  const key = foldSakhaKeyboard(a);
  const b = keyboard[key];
  if (!b || b === a) continue;
  const rb = forms[b];
  // Оставляем пары, где обе формы похожи на настоящие слова с разным разбором;
  // явные опечатки Википедии (та же лемма, нет якутской буквы) носителю не нужны.
  const sameLemma = rb && rb[0].replace(/[ҕҥһөү]/g, (c) => foldSakhaKeyboard(c)) === row[0].replace(/[ҕҥһөү]/g, (c) => foldSakhaKeyboard(c)) && rb[0] !== row[0];
  const aLacksLetters = [...b].filter((c) => /[ҕҥһөү]/.test(c)).length > [...a].filter((c) => /[ҕҥһөү]/.test(c)).length && foldSakhaKeyboard(row[0]) === foldSakhaKeyboard(rb?.[0] ?? "") && row[0] !== rb?.[0];
  const typo = /опечат|ошибочн/i.test(row[4]) || sameLemma || aLacksLetters;
  if (typo) continue;
  const fa = wordWeight(a), fb = wordWeight(b);
  // Форма Википедии — «недописанное» словарное слово (каждая её якутская буква стоит
  // и в словарном написании) и встречается в 30+ раз реже: это опечатка, не пара.
  const subset = a.length === b.length && [...a].every((c, i) => !/[ҕҥһөү]/.test(c) || b[i] === c);
  if (subset && fa * 30 < fb) continue;
  const mean = (w: string) => forms[w] ? `${w}: ${forms[w][3] || forms[w][2]} (${forms[w][4]})` : `${w}: нет в нашей базе разборов`;
  out.push({
    kind: "word",
    key,
    source_ru: "",
    draft: b,
    context: `Частота в якутских текстах: ${b} ${fb}, ${a} ${fa}. Машинный разбор (не проверен носителем): ${mean(b)}; ${mean(a)}`.slice(0, 600),
    options: [b, a]
  });
}
console.log(JSON.stringify(out, null, 1));
console.error("pairs:", out.length);
