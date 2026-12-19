import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { fixSakhaLetters, MAX_FIX_CHARS } from "./fix.js";
import { checkWordforms, lookupWord, MAX_CHECK_CHARS } from "./words.js";
import { countTool } from "./metrics.js";

export const SERVER_NAME = "sakha-language";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = [
  "Tools for the Sakha (Yakut) language from sakhaai.org. All tools are deterministic lookups: no AI models run on this server and no user text is stored.",
  "Typical flow: fix_sakha_letters on text typed without Sakha letters, then check_wordforms, then lookup_word for single words.",
  "Word analyses in our base were made by AI models and only partly checked by native speakers: present them as hints, and never call a word wrong only because it is not in our base."
].join(" ");

const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 1) }]
});

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "fix_sakha_letters",
    {
      title: "Fix Sakha letters",
      description:
        "Restores the Sakha (Yakut) letters ҕ ҥ һ ө ү in text typed with a Russian keyboard or with look-alike characters " +
        "(5/6/г for ҕ, ц/н for ҥ, ь/h for һ, о/е for ө, у for ү; also Latin or Kazakh look-alikes such as ö ü ң ғ). " +
        "Uses the same dictionary as the @sahatyla_bot Telegram bot and sakhaai.org/fix. Russian words, numbers and links are left as they are. " +
        `Returns the corrected text and the list of replacements. Up to ${MAX_FIX_CHARS} characters.`,
      inputSchema: z.object({ text: z.string().min(1).describe("Sakha text to correct") }),
      annotations: READ_ONLY
    },
    async ({ text }) => {
      countTool("fix_sakha_letters");
      const r = fixSakhaLetters(text);
      return json({ text: r.text, replacements_count: r.replacements.length, replacements: r.replacements.slice(0, 500), truncated: r.truncated });
    }
  );

  server.registerTool(
    "check_wordforms",
    {
      title: "Check Sakha word forms",
      description:
        "Checks every Sakha (Yakut) word of a text against our base of about 48 thousand analysed word forms from Sakha Wikipedia " +
        "and 225 thousand words seen in Sakha corpora. Reports words that probably lack Sakha letters, words not in our base with similar known forms, " +
        "and forms whose analysis is disputed. A word missing from the base is not necessarily an error. " +
        `Up to ${MAX_CHECK_CHARS} characters.`,
      inputSchema: z.object({ text: z.string().min(1).describe("Sakha text to check") }),
      annotations: READ_ONLY
    },
    async ({ text }) => {
      countTool("check_wordforms");
      return json(checkWordforms(text));
    }
  );

  server.registerTool(
    "lookup_word",
    {
      title: "Look up a Sakha word",
      description:
        "Dictionary-style information for one Sakha (Yakut) word: lemma, part of speech, Russian meaning, morphemes, other forms of the same lemma, " +
        "usage examples with Russian translation from an open parallel corpus, and the Russian title if a Sakha Wikipedia article has this name. " +
        "Every answer lists its sources and licenses. If the word is typed without Sakha letters it is respelled first.",
      inputSchema: z.object({ word: z.string().min(1).max(100).describe("One Sakha word, e.g. «үлэ» or «оҕолор»") }),
      annotations: READ_ONLY
    },
    async ({ word }) => {
      countTool("lookup_word");
      return json(lookupWord(word));
    }
  );

  server.registerTool(
    "sakha_keyboard_info",
    {
      title: "How to type Sakha letters",
      description: "How to type the Sakha letters ҕ ҥ һ ө ү: free keyboards with autocorrect from sakhaai.org and the usual substitutions.",
      inputSchema: z.object({}),
      annotations: READ_ONLY
    },
    async () => {
      countTool("sakha_keyboard_info");
      return json(KEYBOARD_INFO);
    }
  );

  return server;
}

export const KEYBOARD_INFO = {
  letters: [
    { letter: "ҕ", unicode: "U+0495", capital: "Ҕ U+0494", typed_as: ["5", "6", "г"] },
    { letter: "ҥ", unicode: "U+04A5", capital: "Ҥ U+04A4", typed_as: ["ц", "н"] },
    { letter: "һ", unicode: "U+04BB", capital: "Һ U+04BA", typed_as: ["ь", "h"] },
    { letter: "ө", unicode: "U+04E9", capital: "Ө U+04E8", typed_as: ["о", "е"] },
    { letter: "ү", unicode: "U+04AF", capital: "Ү U+04AE", typed_as: ["у"] }
  ],
  keyboards: {
    page: "https://sakhaai.org/keyboard",
    android: "Free Sakha keyboard with autocorrect and word suggestions (test version, APK from the page). Type in the usual Russian layout, Sakha letters appear by themselves. Works offline; typed text is not sent anywhere.",
    windows: "Free autocorrect for Windows 10 and 11 (ZIP from the page): works in any program with the Russian layout, fixes a word when you press space.",
    online: "https://sakhaai.org/fix restores the letters in pasted text; the Telegram bot @sahatyla_bot does the same with /fix."
  },
  example: { typed: "Улэн хайда5ый", fixed: "Үлэҥ хайдаҕый" },
  feedback: "Words the autocorrect got wrong: info@sakhaai.org"
};
