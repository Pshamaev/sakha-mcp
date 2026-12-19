import { getStore, SOURCES, wordWeight, type FormRow } from "./data.js";
import { foldSakhaKeyboard } from "./fix.js";

// Проверка словоформ и словарная справка по нашей базе. Без ИИ: только поиск
// по готовым таблицам. Незнакомое слово не называем ошибкой: база неполная,
// а разбор сделан моделями и носителем проверен только выборочно.

const WORD = /[A-Za-zА-Яа-яЁёҔҕҤҥӨөҮүҺһ]+/g;
const CYR = /[А-Яа-яЁёҔҕҤҥӨөҮүҺһ]/;
export const MAX_CHECK_CHARS = 20_000;
const MAX_UNIQUE_WORDS = 600;

const RELIABILITY: Record<FormRow[7], string> = {
  agreed: "two_models_agree",
  disputed: "models_disagree",
  single_model: "single_model"
};

function analysis(form: string, row: FormRow) {
  return {
    form,
    lemma: row[0],
    part_of_speech: row[1],
    lemma_ru: row[2],
    form_ru: row[3],
    analysis_ru: row[4],
    morphemes: row[5] || undefined,
    wikipedia_frequency: row[6],
    is_sakha_word: row[8] === 1,
    reliability: RELIABILITY[row[7]],
    native_speaker_checked: false
  };
}

// ---------- похожие слова ----------

let buckets: Map<string, string[]> | null = null;
let sortedVocab: string[] | null = null;

function vocab(): { buckets: Map<string, string[]>; sorted: string[] } {
  if (!buckets || !sortedVocab) {
    const { forms, freq } = getStore();
    const words = new Set<string>();
    for (const [w, row] of Object.entries(forms)) if (row[8] === 1) words.add(w);
    for (const w of Object.keys(freq)) words.add(w);
    buckets = new Map();
    for (const w of words) {
      const key = `${foldSakhaKeyboard(w[0])}|${w.length}`;
      const list = buckets.get(key);
      if (list) list.push(w);
      else buckets.set(key, [w]);
    }
    sortedVocab = [...words].sort();
  }
  return { buckets, sorted: sortedVocab };
}

export function resetVocabForTests(): void {
  buckets = null;
  sortedVocab = null;
}

export function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const weight = wordWeight;

export type Suggestion = { word: string; why: "similar_spelling" | "same_beginning"; distance?: number; corpus_frequency: number; analysed: boolean };

export function suggest(word: string, limit = 5): Suggestion[] {
  const { buckets: b, sorted } = vocab();
  const { forms } = getStore();
  const w = word.toLowerCase();
  const max = w.length <= 4 ? 1 : 2;
  const found: Array<{ word: string; d: number; f: number }> = [];
  for (let len = w.length - max; len <= w.length + max; len++) {
    for (const cand of b.get(`${foldSakhaKeyboard(w[0])}|${len}`) ?? []) {
      if (cand === w) continue;
      const d = levenshtein(w, cand, max);
      if (d <= max) found.push({ word: cand, d, f: weight(cand) });
    }
  }
  found.sort((x, y) => x.d - y.d || y.f - x.f);
  const out: Suggestion[] = found.slice(0, limit).map((c) => ({
    word: c.word, why: "similar_spelling", distance: c.d, corpus_frequency: c.f, analysed: Boolean(forms[c.word])
  }));
  // Агглютинация: редкая форма часто «незнакома», а основа известна.
  if (out.length < limit && w.length >= 6) {
    const seen = new Set(out.map((s) => s.word));
    for (let p = w.length - 1; p >= 4; p--) {
      const prefix = w.slice(0, p);
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < prefix) lo = mid + 1; else hi = mid; }
      const same: string[] = [];
      for (let i = lo; i < sorted.length && sorted[i].startsWith(prefix) && same.length < 400; i++) if (!seen.has(sorted[i]) && sorted[i] !== w) same.push(sorted[i]);
      if (same.length === 0) continue;
      same.sort((x, y) => weight(y) - weight(x));
      for (const s of same.slice(0, limit - out.length)) out.push({ word: s, why: "same_beginning", corpus_frequency: weight(s), analysed: Boolean(forms[s]) });
      break;
    }
  }
  return out;
}

// ---------- check_wordforms ----------

export type WordStatus = "known" | "known_not_sakha" | "letters" | "native_speaker" | "corpus_only" | "unknown";

export function classifyWord(raw: string) {
  const { forms, keyboard, freq, native } = getStore();
  const w = raw.toLowerCase();
  const row = forms[w];
  const spelled = keyboard[foldSakhaKeyboard(w)];
  // В Википедии и корпусе есть и опечатки без якутских букв («улэ» рядом с «үлэ»):
  // известная форма уступает словарному написанию, если та встречается намного чаще.
  if (spelled && spelled !== w && !native[w] && (!row || row[8] !== 1 || weight(spelled) >= 5 * weight(w))) {
    return { status: "letters" as WordStatus, suggestion: spelled };
  }
  if (row && row[8] === 1) return { status: "known" as WordStatus, row };
  if (row) return { status: "known_not_sakha" as WordStatus, row };
  if (native[w]) return { status: "native_speaker" as WordStatus, frequency: freq[w] };
  if (freq[w]) return { status: "corpus_only" as WordStatus, frequency: freq[w] };
  return { status: "unknown" as WordStatus };
}

export function checkWordforms(input: string) {
  const text = input.slice(0, MAX_CHECK_CHARS);
  const occurrences = new Map<string, { count: number; capitalizedMidSentence: boolean; original: string }>();
  for (const m of text.matchAll(WORD)) {
    const token = m[0];
    if (!CYR.test(token)) continue;
    const key = token.toLowerCase();
    const before = text.slice(Math.max(0, (m.index ?? 0) - 3), m.index).trim();
    const midSentence = before !== "" && !/[.!?…:«"„]$/.test(before);
    const cap = token[0] !== token[0].toLowerCase() && midSentence;
    const prev = occurrences.get(key);
    if (prev) { prev.count++; prev.capitalizedMidSentence ||= cap; }
    else if (occurrences.size < MAX_UNIQUE_WORDS) occurrences.set(key, { count: 1, capitalizedMidSentence: cap, original: token });
  }

  const summary: Record<string, number> = { known_two_models_agree: 0, known_models_disagree: 0, known_single_model: 0, known_not_sakha: 0, known_native_speaker: 0, letters: 0, corpus_only: 0, unknown: 0 };
  const letters: unknown[] = [];
  const unknown: unknown[] = [];
  const disputed: unknown[] = [];
  const corpusOnly: unknown[] = [];
  const known: string[] = [];

  for (const [word, info] of occurrences) {
    const c = classifyWord(word);
    if (c.status === "known" && c.row) {
      const rel = RELIABILITY[c.row[7]];
      summary[`known_${rel}`]++;
      if (c.row[7] === "agreed") known.push(word);
      else disputed.push({ word: info.original, count: info.count, ...analysis(word, c.row), note: "Our two models analysed this form differently; treat the analysis as uncertain, not the word as wrong." });
    } else if (c.status === "known_not_sakha") {
      summary.known_not_sakha++;
    } else if (c.status === "letters") {
      summary.letters++;
      letters.push({ word: info.original, count: info.count, suggestion: c.suggestion, note: "Probably typed without Sakha letters (ҕ ҥ һ ө ү). fix_sakha_letters restores them." });
    } else if (c.status === "native_speaker") {
      summary.known_native_speaker++;
      known.push(word);
    } else if (c.status === "corpus_only") {
      summary.corpus_only++;
      corpusOnly.push({ word: info.original, corpus_frequency: c.frequency });
    } else {
      summary.unknown++;
      unknown.push({
        word: info.original,
        count: info.count,
        maybe_proper_name: info.capitalizedMidSentence || undefined,
        suggestions: suggest(word)
      });
    }
  }

  return {
    checked_unique_words: occurrences.size,
    truncated: input.length > MAX_CHECK_CHARS || occurrences.size >= MAX_UNIQUE_WORDS,
    summary,
    letters_to_restore: letters,
    not_in_our_base: unknown,
    disputed_analysis: disputed,
    seen_in_corpus_not_analysed: corpusOnly.slice(0, 100),
    known_words: known.length <= 150 ? known : undefined,
    how_to_read: [
      "not_in_our_base does NOT mean the word is wrong: our base has about 48 thousand analysed forms and 225 thousand corpus words, and Sakha builds many rare forms.",
      "Suggestions are nearby spellings or known forms with the same beginning; check meaning before replacing anything.",
      "Analyses were made by AI models (Claude, cross-checked by Gemini); native speakers checked only a sample. Ask a native speaker when it matters."
    ],
    sources: [SOURCES.wordforms, SOURCES.native, SOURCES.corpus, SOURCES.keyboard]
  };
}

// ---------- lookup_word ----------

export function lookupWord(input: string) {
  const { forms, keyboard, freq, nefu, titles, lemmaForms, native } = getStore();
  const asTyped = (input.trim().match(WORD) ?? [""]).join("-").toLowerCase();
  if (!asTyped || !CYR.test(asTyped)) return { found: false, query: input, note: "Give one Sakha word in Cyrillic." };
  const first = asTyped.split("-")[0];
  let word = first;
  let respelled: string | undefined;
  // Как в check_wordforms: опечатка из Википедии («киьи») уступает словарному
  // написанию («киһи»), если то встречается намного чаще.
  const spelled = keyboard[foldSakhaKeyboard(word)];
  const typedRow = forms[word];
  if (spelled && spelled !== word && !native[word] && (!typedRow || typedRow[8] !== 1 || weight(spelled) >= 5 * weight(word))) {
    respelled = spelled;
    word = spelled;
  }

  const row = forms[word];
  const lemma = row?.[0]?.toLowerCase();
  const lemmaRow = lemma && lemma !== word ? forms[lemma] : undefined;
  const relatedForms = lemma ? (lemmaForms.get(lemma) ?? []).filter((f) => f !== word).slice(0, 12) : [];

  const exampleIds = nefu.index[word] ?? (lemma ? nefu.index[lemma] : undefined) ?? [];
  const corpusExamples = exampleIds.map((id) => ({ sah: nefu.pairs[id][0], ru: nefu.pairs[id][1] }));
  const titleKey = titles[word] ? word : lemma && titles[lemma] ? lemma : undefined;
  const title = titleKey ? titles[titleKey] : undefined;

  const found = Boolean(row || native[word] || freq[word] || corpusExamples.length || title);
  const sources: unknown[] = [];
  if (row) sources.push(SOURCES.wordforms);
  if (native[word]) sources.push(SOURCES.native);
  if (freq[word]) sources.push(SOURCES.corpus);
  if (corpusExamples.length) sources.push(SOURCES.nefu);
  if (title) sources.push(SOURCES.titles);
  if (respelled) sources.push(SOURCES.keyboard);

  return {
    found,
    query: input,
    word,
    respelled_from: respelled ? first : undefined,
    entry: row ? { ...analysis(word, row), wikipedia_example: row[9] || undefined } : undefined,
    lemma_entry: lemmaRow ? analysis(lemma!, lemmaRow) : undefined,
    other_forms_of_lemma: relatedForms.length ? relatedForms.map((f) => ({ form: f, form_ru: forms[f][3], reliability: RELIABILITY[forms[f][7]] })) : undefined,
    native_speaker_confirmed: native[word] ? true : undefined,
    corpus_frequency: freq[word] ?? undefined,
    wikipedia_article_title_ru: titleKey ? { sah: titleKey, ru: title } : undefined,
    usage_examples: corpusExamples.length ? corpusExamples : undefined,
    suggestions: found ? undefined : suggest(word),
    notes: [
      "Analyses and translations were made by AI models and are not checked by native speakers in full; reliability says whether two models agreed.",
      "Usage examples come from the NEFU / Olonkho Institute corpus; some Russian lines may be misaligned."
    ],
    sources
  };
}
