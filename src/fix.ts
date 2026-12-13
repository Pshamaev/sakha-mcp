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
    .replace(/[ҕ56]/g, "г")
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

export function applyKeyboardRules(token: string): string {
  let t = token.replace(new RegExp(`(?<=[${LETTER}])[56]|[56](?=[${LETTER}])`, "g"), "ҕ");
  if (SAKHA_LOOK.test(t)) {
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
    const eFold = SAKHA_LOOK.test(normalized) && folded.includes("е") ? folded.replace(/е/g, "о") : null;
    const best = map[folded] ?? (eFold ? map[eFold] : undefined);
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
