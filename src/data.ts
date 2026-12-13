import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// Данные лежат в data/*.json.gz (собирает tools/build_data.py). Грузятся один
// раз при первом обращении и дальше живут в памяти: сервер только читает.

const DATA_DIR = new URL("../data/", import.meta.url);

function load<T>(name: string): T {
  return JSON.parse(gunzipSync(readFileSync(new URL(name, DATA_DIR))).toString("utf8")) as T;
}

// [lemma, pos, lemma_ru, form_ru, analysis_ru, morphemes, frequency, status, is_sakha, example, confidence]
export type FormRow = [string, string, string, string, string, string, number, "agreed" | "disputed" | "single_model", 0 | 1, string, string];

export type Store = {
  keyboard: Record<string, string>;
  forms: Record<string, FormRow>;
  freq: Record<string, number>;
  nefu: { pairs: Array<[string, string]>; index: Record<string, number[]> };
  titles: Record<string, string>;
  lemmaForms: Map<string, string[]>;
};

let store: Store | null = null;

export function setStoreForTests(s: Partial<Store>): void {
  store = {
    keyboard: {}, forms: {}, freq: {}, nefu: { pairs: [], index: {} }, titles: {}, lemmaForms: new Map(),
    ...s
  };
  if (!s.lemmaForms) store.lemmaForms = buildLemmaForms(store.forms);
}

function buildLemmaForms(forms: Record<string, FormRow>): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [form, row] of Object.entries(forms)) {
    const lemma = row[0].toLowerCase();
    if (!lemma) continue;
    const list = map.get(lemma);
    if (list) list.push(form);
    else map.set(lemma, [form]);
  }
  for (const list of map.values()) list.sort((a, b) => (forms[b][6] ?? 0) - (forms[a][6] ?? 0));
  return map;
}

export function getStore(): Store {
  if (!store) {
    const forms = load<Record<string, FormRow>>("wordforms.json.gz");
    store = {
      keyboard: load("keyboard-index.json.gz"),
      forms,
      freq: load("corpus-freq.json.gz"),
      nefu: load("nefu-examples.json.gz"),
      titles: load("wiki-titles.json.gz"),
      lemmaForms: buildLemmaForms(forms)
    };
  }
  return store;
}

// Насколько слово частое: Википедия или веб-корпус, что больше.
export function wordWeight(word: string): number {
  const { forms, freq } = getStore();
  return Math.max(freq[word] ?? 0, forms[word]?.[6] ?? 0);
}

export const SOURCES = {
  wordforms: {
    name: "Sakha Wikipedia word forms analysed by Claude, cross-checked by Gemini (sakhaai.org)",
    license: "CC BY-SA 4.0",
    url: "https://sah.wikipedia.org",
    note: "Machine analysis; native speakers checked only a sample."
  },
  corpus: {
    name: "Word frequencies from Sakha Wikipedia, FineWeb-2 and MADLAD-400 (counts only, no texts)",
    license: "counts derived from CC BY-SA 4.0 and ODC-By 1.0 data"
  },
  keyboard: {
    name: "sakhaai.org autocorrect dictionary (same as @sahatyla_bot and sakhaai.org/fix)",
    license: "CC BY-SA 4.0",
    url: "https://sakhaai.org/fix"
  },
  nefu: {
    name: "Sakha-Russian parallel corpus, M. K. Ammosov North-Eastern Federal University (NEFU), Olonkho Research Institute",
    license: "CC BY 4.0",
    url: "https://huggingface.co/datasets/averoo/sakha-russian-parallel-corpora-all",
    note: "Some lines in the corpus are misaligned; the Russian side may not match exactly."
  },
  titles: {
    name: "Sakha Wikipedia article titles linked to Russian Wikipedia",
    license: "CC BY-SA 4.0",
    url: "https://sah.wikipedia.org"
  }
} as const;
