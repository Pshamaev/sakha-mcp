// Замер инструментов на предложениях корпуса СВФУ (его нет в словаре автоисправления).
// npx tsx eval/run-eval.ts [N]
import { getStore } from "../src/data.js";
import { fixSakhaLetters } from "../src/fix.js";
import { checkWordforms } from "../src/words.js";

const N = Number(process.argv[2] ?? 1000);
const { nefu } = getStore();
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const sents = nefu.pairs.map((p) => p[0]).filter((s) => /[ҕҥһөү]/.test(s));
const sample: string[] = [];
for (let i = 0; i < N; i++) sample.push(sents[Math.floor(rnd() * sents.length)]);

const STYLES: Record<string, Record<string, string>> = {
  "г/н/х/о/у": { "ҕ": "г", "ҥ": "н", "һ": "х", "ө": "о", "ү": "у", "Ҕ": "Г", "Ҥ": "Н", "Һ": "Х", "Ө": "О", "Ү": "У" },
  "5/ц/ь/е/у": { "ҕ": "5", "ҥ": "ц", "һ": "ь", "ө": "е", "ү": "у", "Ҕ": "5", "Ҥ": "Ц", "Һ": "Ь", "Ө": "Е", "Ү": "У" }
};
const W = /[А-Яа-яЁёҔҕҤҥӨөҮүҺһ0-9]+/g;

for (const [name, map] of Object.entries(STYLES)) {
  let words = 0, damaged = 0, restored = 0, wrong = 0;
  for (const s of sample) {
    const broken = s.replace(/[ҕҥһөүҔҤҺӨҮ]/g, (c) => map[c] ?? c);
    const fixed = fixSakhaLetters(broken).text;
    const a = s.match(W) ?? [], b = broken.match(W) ?? [], c = fixed.match(W) ?? [];
    if (a.length !== c.length) continue;
    a.forEach((w, i) => {
      words++;
      if (b[i] !== w) { damaged++; if (c[i] === w) restored++; }
      else if (c[i] !== w) wrong++;
    });
  }
  console.log(`fix ${name}: words ${words}, damaged ${damaged}, restored ${restored} (${(100 * restored / damaged).toFixed(1)}%), clean words spoiled ${wrong} (${(100 * wrong / (words - damaged)).toFixed(2)}%)`);
}

// check_wordforms: чистые предложения против предложений с испорченной словоформой
let cleanWords = 0, cleanFlagged = 0, cleanLetters = 0, errs = 0, errFlagged = 0, errSuggested = 0;
for (const s of sample) {
  const r = checkWordforms(s);
  cleanWords += r.checked_unique_words;
  cleanFlagged += r.summary.unknown;
  cleanLetters += r.summary.letters;
  const words = (s.match(/[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]{5,}/g) ?? []);
  if (!words.length) continue;
  const w = words[Math.floor(rnd() * words.length)];
  const i = 1 + Math.floor(rnd() * (w.length - 2));
  const kind = rnd();
  const bad = kind < 0.33 ? w.slice(0, i) + w.slice(i + 1) : kind < 0.66 ? w.slice(0, i) + w[i] + w.slice(i) : w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
  if (bad === w) continue;
  errs++;
  const rb = checkWordforms(bad);
  const u = rb.not_in_our_base as Array<{ suggestions: Array<{ word: string }> }>;
  if (u.length || rb.letters_to_restore.length) errFlagged++;
  if (u[0]?.suggestions.some((x) => x.word === w.toLowerCase())) errSuggested++;
}
console.log(`check clean: unique words ${cleanWords}, flagged not_in_base ${cleanFlagged} (${(100 * cleanFlagged / cleanWords).toFixed(1)}%), flagged letters ${cleanLetters}`);
console.log(`check broken word forms: ${errs}, flagged ${errFlagged} (${(100 * errFlagged / errs).toFixed(1)}%), original among suggestions ${errSuggested} (${(100 * errSuggested / errs).toFixed(1)}%)`);
