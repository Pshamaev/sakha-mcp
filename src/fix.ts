import { readFileSync } from "node:fs";
import { getStore, wordWeight } from "./data.js";

// Восстановление якутских букв ҕ ҥ һ ө ү. Ядро перенесено из бота
// @sahatyla_bot (yakut-telegram-bot/src/keyboard-fix.ts, коммит b8aa119) и
// работает на том же словаре, что бот, sakhaai.org/fix и клавиатуры. Без ИИ.
// Сверху добавлена замена похожих чужих символов (латинские буквы-двойники,
// казахские ң ғ, латинские ö ü и т. п.) и две защиты уже набранных букв
// (см. keepTyped): у бота их нет, 13.12.2026 на 10 359 верных формах Википедии
// с якутскими буквами движок бота менял 60 (доҕоруҥ -> доҕорун, өйүҥ -> өйүн).

export const MAX_FIX_CHARS = 20_000;

export function foldSakhaKeyboard(word: string): string {
  return word
    .toLowerCase()
    .replace(/[ҕ356]/g, "г")
    .replace(/[ҥц]/g, "н")
    .replace(/[һьh]/g, "х")
    .replace(/ө/g, "о")
    .replace(/ү/g, "у")
    .replace(/ё/g, "е");
}

function matchCase(src: string, dst: string): string {
  if (src.length > 1 && src === src.toUpperCase() && src !== src.toLowerCase()) return dst.toUpperCase();
  if (src[0] && src[0] !== src[0].toLowerCase()) return dst[0].toUpperCase() + dst.slice(1);
  return dst;
}

const LETTER = "А-Яа-яЁёҔҕҤҥӨөҮүҺһ";
const SAKHA_LOOK = /(ыа|иэ|уо|үө|аа|ээ|ии|оо|уу|ыы|ҕ|ҥ|һ|ө|ү|^дь|^нь)/i;

// «е» вместо «ө» без якутских примет («уерэт» -> «үөрэт», 19.12.2026), как в боте (коммит ee3a3b1) и клавиатурах.
// Русские слова не трогаем по стоп-списку клавиатуры: строчная запись запрещает всегда, с заглавной только
// слово, набранное с заглавной (имя).
let ruStop: Set<string> | null = null;
function isRussianStop(token: string): boolean {
  ruStop ??= new Set(readFileSync(new URL("../data/russian-stop.txt", import.meta.url), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const low = token.toLowerCase().replace(/ё/g, "е");
  if (ruStop.has(low)) return true;
  return token[0] !== token[0].toLowerCase() && ruStop.has(low[0].toUpperCase() + low.slice(1));
}

// Без примет принимаем, только если форма из словаря с «ө» и в слове меняется ещё что-то (у -> ү, н -> ҥ):
// одно «е» -> «ө» почти всегда русское слово или имя (Степан, ЕС).
function eHit(hit: string | undefined, sakhaLook: boolean, folded: string): string | undefined {
  if (!hit) return undefined;
  if (sakhaLook) return hit;
  return hit.includes("ө") && hit.replace(/ө/g, "е") !== folded ? hit : undefined;
}

export function applyKeyboardRules(token: string): string {
  let t = token.replace(new RegExp(`(?<=[${LETTER}])[56]|[56](?=[${LETTER}])`, "g"), "ҕ");
  if (SAKHA_LOOK.test(t)) {
    // «3» вместо «ҕ» (20.12.2026, пользователь: «Ҕ оннугар 3 суруйууну көннөрбөт»): по словарю всегда, без словаря
    // только в слове с якутскими приметами, чтобы не трогать «3D» и опечатки в русских словах.
    t = t.replace(new RegExp(`(?<=[${LETTER}])3|3(?=[${LETTER}])`, "g"), "ҕ");
    t = t.replace(/цц/g, "ҥҥ").replace(/ЦЦ/g, "ҤҤ");
    t = t.replace(/ц(?=$|[^аэиоуыөүяеёюАЭИОУЫӨҮЯЕЁЮ])/g, "ҥ").replace(/Ц(?=$|[^аэиоуыөүяеёюАЭИОУЫӨҮЯЕЁЮ])/g, "Ҥ");
    t = t.replace(/h/g, "һ").replace(/H/g, "Һ");
    t = t.replace(/(?<=[аэиоуыөүАЭИОУЫӨҮ])ь(?=[аэиоуыөүАЭИОУЫӨҮ])/g, "һ");
  }
  return t;
}

// Символы из других алфавитов, которые выглядят как якутские буквы.
const LOOKALIKE: Record<string, string> = {
  "ö": "ө", "Ö": "Ө", "ӧ": "ө", "Ӧ": "Ө", "ɵ": "ө", "Ɵ": "Ө", "ő": "ө", "Ő": "Ө",
  "ü": "ү", "Ü": "Ү", "ӱ": "ү", "Ӱ": "Ү", "ұ": "ү", "Ұ": "Ү", "ű": "ү", "Ű": "Ү",
  "ң": "ҥ", "Ң": "Ҥ", "ŋ": "ҥ", "Ŋ": "Ҥ", "ӈ": "ҥ", "Ӈ": "Ҥ", "ӊ": "ҥ", "Ӊ": "Ҥ",
  "ғ": "ҕ", "Ғ": "Ҕ", "ӻ": "ҕ", "Ӻ": "Ҕ", "ğ": "ҕ", "Ğ": "Ҕ",
  "ћ": "һ", "Ћ": "Һ", "ħ": "һ", "Ħ": "Һ"
};
// Латинские двойники кириллицы: меняются только внутри слов с кириллицей.
const LATIN_TWIN: Record<string, string> = {
  a: "а", A: "А", e: "е", E: "Е", o: "о", O: "О", p: "р", P: "Р", c: "с", C: "С",
  x: "х", X: "Х", y: "у", Y: "У", k: "к", K: "К", M: "М", T: "Т", B: "В", H: "Н"
};
const LOOKALIKE_CHARS = Object.keys(LOOKALIKE).join("");
const TOKEN = new RegExp(`[A-Za-zА-Яа-яЁёҔҕҤҥӨөҮүҺһ0-9${LOOKALIKE_CHARS}]+`, "g");

function normalizeLookalikes(token: string): string {
  let t = token.replace(new RegExp(`[${LOOKALIKE_CHARS}]`, "g"), (ch) => LOOKALIKE[ch] ?? ch);
  if (/[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]/.test(t) && /[A-Za-z]/.test(t)) {
    // h внутри якутского слова оставляем движку: это одна из привычных замен һ.
    t = t.replace(/[A-Za-z]/g, (ch) => (ch === "h" || ch === "H" ? ch : LATIN_TWIN[ch] ?? ch));
  }
  // Слово так и осталось латинским (Öl, Müller, Ankara): это не якутский, не трогаем.
  if (/[A-GI-Za-gi-z]/.test(t)) return token;
  return t;
}

const SAKHA = /[ҕҥһөүҔҤҺӨҮ]/;

// Словарная замена не должна портить слово, где якутские буквы уже набраны:
// 1) набранную якутскую букву не убираем и не меняем;
// 2) известную форму не меняем на похожую, если та не намного чаще.
function keepTyped(typed: string, candidate: string): boolean {
  if (!SAKHA.test(typed)) return false;
  if (typed.length === candidate.length) {
    for (let i = 0; i < typed.length; i++) if (SAKHA.test(typed[i]) && typed[i].toLowerCase() !== candidate[i].toLowerCase()) return true;
  }
  const row = getStore().forms[typed.toLowerCase()];
  return Boolean(row && row[8] === 1 && wordWeight(typed.toLowerCase()) * 5 >= wordWeight(candidate.toLowerCase()));
}

// «з» вместо «ҕ» (17.12.2026, пример пользователя сайта: озо, күөрчэзи). Перенесено с сайта (Sakha AI, коммит 0a51cad,
// web/lib/keyboard-core.ts). В исконных якутских словах «з» нет, поэтому «з» читаем как «ҕ» только последней попыткой:
// слова нет в словаре как есть и словарь знает форму с «ҕ». Z_STOP: русские слова, которые совпали бы с якутскими
// (проверка орфографии Windows ru-RU по вариантам словаря). Z_STOP_CAP: русские только с заглавной (имена, города).
// Z_STEMS: заимствования, которые в якутском пишутся с «з» (базатыгар, сезоонугар).
const Z_STOP = new Set(
  ("абаза абазам аза азам азан азаны азы баз база базам базар базара базарах базары базах безе бозону бозу бузун ваза " +
    "дозор дозору коз козон козу лигаза лозой маза мазала мазан мазаны музу озон озону озоны показа саз саза сазан сазана " +
    "сазаны сазах своза стаза таз таза узус хаза хазан хазана хазаны хазар хазы").split(" ")
);
// «тозо» убрано 20.12.2026: «Тоҕо» в начале предложения частое, русское «Тозо» редкое (жалоба пользователя сайта).
const Z_STOP_CAP = new Set(
  "азар азара азас азата азия арзас мазай монзе нияза рамаза созон суз тамаза тараза тарзана хараза".split(" ")
);
const Z_STEMS = ["база", "азия", "казаан", "сезоон", "дуоза"];

// Слово с заглавной посреди предложения чаще имя (Тозун, Орозо): «з» в нём не трогаем.
function startsSentence(text: string, at: number): boolean {
  return at === 0 || /(^|[.!?…\n]["»)]*)\s*["«(]*$/.test(text.slice(Math.max(0, at - 12), at));
}

function zAsGh(map: Record<string, string>, token: string, folded: string): string | undefined {
  if (!folded.includes("з")) return undefined;
  const lc = token.toLowerCase();
  if (Z_STOP.has(lc) || (Z_STOP_CAP.has(lc) && token[0] !== token[0].toLowerCase())) return undefined;
  if (Z_STEMS.some((stem) => lc.startsWith(stem))) return undefined;
  const g = folded.replace(/з/g, "г");
  const hit = map[g] ?? (SAKHA_LOOK.test(token) && g.includes("е") ? map[g.replace(/е/g, "о")] : undefined);
  // Только если правильная форма действительно с «ҕ»: иначе «з» могла стать простой «г».
  return hit && hit.includes("ҕ") ? hit : undefined;
}

export type Replacement = { from: string; to: string; offset: number; reason: "dictionary" | "rule" | "lookalike" };

export function fixSakhaLetters(input: string): { text: string; replacements: Replacement[]; truncated: boolean } {
  const map = getStore().keyboard;
  const replacements: Replacement[] = [];
  const source = input.slice(0, MAX_FIX_CHARS);
  const text = source.replace(TOKEN, (token, offset: number) => {
    if (/^\d+$/.test(token)) return token;
    const normalized = normalizeLookalikes(token);
    if (!/[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]/.test(normalized)) return token;
    const folded = foldSakhaKeyboard(normalized);
    const sakhaLook = SAKHA_LOOK.test(normalized);
    const eFold = folded.includes("е") && (sakhaLook || !isRussianStop(normalized)) ? folded.replace(/е/g, "о") : null;
    const best =
      map[folded] ??
      (eFold ? eHit(map[eFold], sakhaLook, folded) : undefined) ??
      (startsSentence(source, offset) || normalized[0] === normalized[0].toLowerCase() ? zAsGh(map, normalized, folded) : undefined);
    const fixed = best
      ? (best === normalized.toLowerCase() || keepTyped(normalized, best) ? normalized : matchCase(normalized, best))
      : applyKeyboardRules(normalized);
    if (fixed !== token) {
      const reason = fixed === normalized ? "lookalike" : best ? "dictionary" : "rule";
      replacements.push({ from: token, to: fixed, offset, reason });
    }
    return fixed;
  });
  return { text, replacements, truncated: input.length > MAX_FIX_CHARS };
}
