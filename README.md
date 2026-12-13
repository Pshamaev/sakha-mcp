# Sakha language MCP connector

Open [Model Context Protocol](https://modelcontextprotocol.io) server for the Sakha (Yakut) language,
from [sakhaai.org](https://sakhaai.org).

Any assistant that supports remote MCP servers (Claude, ChatGPT and others) can use it. The assistant's own
model does the thinking; this server only runs cheap deterministic lookups. **No AI models run on the server,
and texts sent to it are not stored** (logs hold only counters and errors).

Endpoint (when deployed): `https://mcp.sakhaai.org/mcp` (Streamable HTTP, no sign-in).

## Tools

| Tool | What it does |
|------|--------------|
| `fix_sakha_letters(text)` | Restores ҕ ҥ һ ө ү in text typed with a Russian keyboard (5/6/г, ц/н, ь/h, о/е, у) or with look-alike characters (ö ü ң ғ, Latin twins). Same dictionary as the @sahatyla_bot bot and sakhaai.org/fix. Never removes a Sakha letter the user typed. |
| `check_wordforms(text)` | Checks each word against ~48 000 analysed word forms from Sakha Wikipedia and ~225 000 corpus words: missing Sakha letters, words not in the base (with similar known forms), disputed analyses. Not in the base ≠ wrong. |
| `lookup_word(word)` | Lemma, part of speech, Russian meaning, morphemes, other forms of the lemma, usage examples with Russian translation, Wikipedia title; with sources and licenses. |
| `sakha_keyboard_info()` | How to type the Sakha letters; free keyboards from sakhaai.org/keyboard. |

## Run

```
npm ci
npm test
npm run build && npm start          # http://localhost:8787/mcp
```

Environment: `PORT` (8787), `HOST` (0.0.0.0), `TRUST_PROXY=1` behind a proxy, `ALLOWED_HOSTS` (e.g. `mcp.sakhaai.org`),
`ALLOWED_ORIGINS` (optional), `RATE_PER_IP_PER_MIN` (300), `RATE_GLOBAL_PER_MIN` (3000), `METRICS_TOKEN` (enables `GET /metrics`).

Rebuild the data (needs the private source folders): `python -I tools/build_data.py --help`.
Quality check: `npx tsx eval/run-eval.ts 1000`.

The server uses MCP TypeScript SDK v2: it serves the 2026-07-28 protocol and, statelessly, 2025-era clients.

## License

Code: Apache-2.0. Data in `data/` keeps the licenses of its sources (CC BY-SA 4.0, CC BY 4.0): see [NOTICE](NOTICE).

---

## По-русски

Открытый MCP-коннектор для якутского языка. Подключается к Claude, ChatGPT и другим системам с поддержкой MCP.
Сервер не вызывает моделей ИИ и не хранит тексты. Четыре инструмента: исправление якутских букв, проверка
словоформ по нашей базе, словарная справка с источниками, как набирать буквы. Разбор словоформ сделан моделями
(Claude, сверка Gemini), носители проверили только выборку: незнакомое слово не значит ошибку.
