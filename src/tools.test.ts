import { describe, expect, it } from "vitest";
import { fixSakhaLetters } from "./fix.js";
import { checkWordforms, levenshtein, lookupWord } from "./words.js";
import { RateLimiter } from "./rate-limit.js";
import { agentFamily, clientKind, countTool, loadMetrics, requestClient, resetMetricsForTests, saveMetrics, snapshot } from "./metrics.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEYBOARD_INFO } from "./server.js";

// Проверки на настоящих данных data/*.json.gz. Якутские примеры взяты из
// страницы sakhaai.org/keyboard и частых слов Википедии; правила, где нужен
// носитель, сюда не записаны.

describe("fix_sakha_letters", () => {
  it("«е» вместо «ө» без якутских примет (19.12.2026), русское не трогает", () => {
    expect(fixSakhaLetters("Саха тылын уерэт, саха тылын комускээ").text).toBe("Саха тылын үөрэт, саха тылын көмүскээ");
    expect(fixSakhaLetters("уерэтэр").text).toBe("үөрэтэр");
    const ru = "Тебе и мене, белое небо, перед сеткой, нечего бояться, весело. Степан, ЕС";
    expect(fixSakhaLetters(ru).text).toBe(ru);
  });

  it("restores letters like the bot", () => {
    expect(fixSakhaLetters("Улэн хайда5ый").text).toBe("Үлэҥ хайдаҕый");
    expect(fixSakhaLetters("Киьи оголоро").text).toBe("Киһи оҕолоро");
  });

  it("replaces look-alike characters from other alphabets", () => {
    const r = fixSakhaLetters("үлэң");
    expect(r.text).toBe("үлэҥ");
    expect(r.replacements[0].reason).toBe("lookalike");
    expect(fixSakhaLetters("оғолор").text).toBe("оҕолор");
    expect(fixSakhaLetters("киhи").text).toBe("киһи"); // латинская h
    expect(fixSakhaLetters("c\u0430xa").text).toBe("саха"); // латинские c, x, a
  });

  it("leaves Russian, Latin words, numbers and links alone", () => {
    const src = "работа Öl Müller 2026 www.sakhaai.org";
    expect(fixSakhaLetters(src).text).toBe(src);
  });

  it("keeps Sakha letters the user already typed", () => {
    expect(fixSakhaLetters("доҕоруҥ").text).toBe("доҕоруҥ");
    expect(fixSakhaLetters("өйүҥ").text).toBe("өйүҥ");
  });

  it("reports offsets of replacements", () => {
    const r = fixSakhaLetters("Мин улэлиибин");
    for (const x of r.replacements) expect("Мин улэлиибин".slice(x.offset, x.offset + x.from.length)).toBe(x.from);
  });
});

describe("check_wordforms", () => {
  it("separates known words, missing letters and unknown words", () => {
    const r = checkWordforms("Оҕолор кинигэни ааҕаллар. Улэ элбэх. Сахалыы тылы үөрэтиэххэйбит.");
    expect(r.known_words).toEqual(expect.arrayContaining(["оҕолор", "кинигэни", "ааҕаллар", "элбэх"]));
    expect(r.letters_to_restore).toEqual([expect.objectContaining({ word: "Улэ", suggestion: "үлэ" })]);
    const unknown = r.not_in_our_base as Array<{ word: string; suggestions: unknown[] }>;
    expect(unknown.map((u) => u.word)).toEqual(["үөрэтиэххэйбит"]);
    expect(unknown[0].suggestions.length).toBeGreaterThan(0);
    expect(r.how_to_read[0]).toMatch(/NOT mean the word is wrong/);
  });

  it("counts words confirmed by a native speaker as known", () => {
    const r = checkWordforms("түһэриэхпин кэпсэтиэххэ сыыһабын биэрээр");
    expect(r.summary.known_native_speaker).toBe(4);
    expect(r.summary.corpus_only).toBe(0);
    expect(r.known_words).toEqual(expect.arrayContaining(["түһэриэхпин", "кэпсэтиэххэ", "сыыһабын", "биэрээр"]));
    expect(lookupWord("сыыһабын").native_speaker_confirmed).toBe(true);
  });

  it("marks disputed analyses as disputed, not as errors", () => {
    const r = checkWordforms("диэн");
    expect(r.summary.known_models_disagree).toBe(1);
    expect(r.not_in_our_base).toEqual([]);
  });

  it("ignores Latin-only words and numbers", () => {
    expect(checkWordforms("hello 2026").checked_unique_words).toBe(0);
  });
});

describe("lookup_word", () => {
  it("finds an analysed word with sources", () => {
    const r = lookupWord("оҕо");
    expect(r.found).toBe(true);
    expect(r.entry?.lemma_ru).toMatch(/ребён/);
    expect(r.other_forms_of_lemma?.length).toBeGreaterThan(3);
    expect((r.sources as Array<{ license: string }>).every((s) => s.license)).toBe(true);
  });

  it("respells a word typed without Sakha letters", () => {
    const r = lookupWord("огото");
    expect(r.word).toBe("оҕото");
    expect(r.respelled_from).toBe("огото");
  });

  it("prefers the dictionary spelling over a Wikipedia typo", () => {
    const r = lookupWord("киьи");
    expect(r.word).toBe("киһи");
    expect(r.respelled_from).toBe("киьи");
  });

  it("shows only usage examples written with Sakha letters", () => {
    for (const ex of lookupWord("киһи").usage_examples ?? []) {
      expect(ex.sah).toMatch(/[ҕҥһөү]/);
      expect(ex.sah).not.toMatch(/[а-я][56]|[56][а-я]/i);
    }
  });

  it("gives usage examples with the NEFU source", () => {
    const r = lookupWord("киһи");
    expect(r.usage_examples?.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.sources)).toContain("CC BY 4.0");
  });

  it("answers unknown words with suggestions, not errors", () => {
    const r = lookupWord("үөрэтиэххэйбит");
    expect(r.found).toBe(false);
    expect(r.suggestions?.length).toBeGreaterThan(0);
  });

  it("asks for Cyrillic input", () => {
    expect(lookupWord("hello").found).toBe(false);
  });
});

describe("helpers", () => {
  it("levenshtein with a cutoff", () => {
    expect(levenshtein("саха", "сахa", 2)).toBe(1);
    expect(levenshtein("а", "абвгд", 2)).toBe(3);
  });

  it("rate limiter blocks after the limit and resets after the window", () => {
    let now = 0;
    const rl = new RateLimiter(2, 1000, () => now);
    expect(rl.take("ip")).toBe(true);
    expect(rl.take("ip")).toBe(true);
    expect(rl.take("ip")).toBe(false);
    expect(rl.take("other")).toBe(true);
    now = 1000;
    expect(rl.take("ip")).toBe(true);
  });

  it("keyboard info lists the five letters", () => {
    expect(KEYBOARD_INFO.letters.map((l) => l.letter).join("")).toBe("ҕҥһөү");
  });
});

describe("з typed for ҕ and Kazakh ң/ғ (site user, 17.12.2026)", () => {
  it("reads з as ҕ only when the dictionary knows the ҕ form", () => {
    expect(fixSakhaLetters("озо").text).toBe("оҕо");
    expect(fixSakhaLetters("күөрчэзи").text).toBe("күөрчэҕи");
    expect(fixSakhaLetters("тоңорон").text).toBe("тоҥорон");
  });

  it("keeps Russian words, loan stems and names mid-sentence", () => {
    for (const w of ["база", "базатыгар", "озон", "показа", "сезоонугар", "магазин", "мороз"]) expect(fixSakhaLetters(w).text).toBe(w);
    expect(fixSakhaLetters("Кини Тозо диэн").text).toBe("Кини Тозо диэн");
  });
});

describe("metrics", () => {
  it("names clients by User-Agent without keeping it whole", () => {
    expect(clientKind("Claude-User/1.0")).toBe("claude");
    expect(clientKind("openai-mcp/1.0.0")).toBe("chatgpt");
    expect(clientKind("python-httpx/0.27")).toBe("scripts");
    expect(clientKind(undefined)).toBe("none");
    expect(agentFamily("Claude-User/1.0 (+https://x)")).toBe("Claude-User");
  });

  it("counts tools per client and keeps counters across restarts", () => {
    resetMetricsForTests();
    requestClient.run("claude", () => countTool("lookup_word"));
    countTool("lookup_word");
    const s = snapshot();
    expect(s.counters["lookup_word"]).toBe(2);
    expect(s.counters["lookup_word.claude"]).toBe(1);
    expect(s.counters["lookup_word.unknown"]).toBe(1);
    expect(Object.values(s.days)[0]["lookup_word"]).toBe(2);
    const file = join(mkdtempSync(join(tmpdir(), "mcp-")), "m", "metrics.json");
    saveMetrics(file);
    resetMetricsForTests();
    loadMetrics(file);
    expect(snapshot().counters["lookup_word"]).toBe(2);
  });
});
