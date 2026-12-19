import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// Только счётчики: тексты пользователей не пишутся ни в логи, ни на диск.
// Считаем всего и по дням (день по UTC). Если задан METRICS_FILE (диск Railway),
// счётчики переживают перезапуски и выкатки.

type Counters = Record<string, number>;
type Saved = { since: string; total: Counters; days: Record<string, Counters> };

const KEEP_DAYS = 400;
const MAX_KEYS_PER_DAY = 300;

let data: Saved = { since: new Date().toISOString(), total: {}, days: {} };
const startedAt = new Date().toISOString();

// Какой клиент прислал запрос: claude, chatgpt, ... (по User-Agent, без IP).
export const requestClient = new AsyncLocalStorage<string>();

export function clientKind(userAgent: string | undefined): string {
  const ua = (userAgent ?? "").toLowerCase();
  if (!ua) return "none";
  if (/claude|anthropic/.test(ua)) return "claude";
  if (/openai|chatgpt/.test(ua)) return "chatgpt";
  if (/cursor/.test(ua)) return "cursor";
  if (/copilot|vscode|visual studio/.test(ua)) return "vscode";
  if (/gemini|google/.test(ua)) return "google";
  if (/mcp-remote|inspector|modelcontextprotocol/.test(ua)) return "mcp_tools";
  if (/python|httpx|aiohttp|node|undici|axios|curl|wget|go-http|java|okhttp/.test(ua)) return "scripts";
  return "other";
}

// Первое слово User-Agent без версии, чтобы видеть новых клиентов. Не больше 40 знаков.
export function agentFamily(userAgent: string | undefined): string {
  const first = (userAgent ?? "").trim().split(/[\s/;(]/)[0] ?? "";
  return first.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40) || "none";
}

function bump(map: Counters, key: string, by: number, limit: number): void {
  if (!(key in map) && Object.keys(map).length >= limit) key = "other_keys";
  map[key] = (map[key] ?? 0) + by;
}

export function count(name: string, by = 1): void {
  const day = new Date().toISOString().slice(0, 10);
  bump(data.total, name, by, MAX_KEYS_PER_DAY * 2);
  bump((data.days[day] ??= {}), name, by, MAX_KEYS_PER_DAY);
}

// Вызов инструмента: всего и по клиенту.
export function countTool(name: string): void {
  count(name);
  count(`${name}.${requestClient.getStore() ?? "unknown"}`);
}

export function snapshot(): { started_at: string; since: string; counters: Counters; days: Record<string, Counters> } {
  const sorted = (c: Counters) => Object.fromEntries(Object.entries(c).sort());
  const days: Record<string, Counters> = {};
  for (const d of Object.keys(data.days).sort().slice(-60)) days[d] = sorted(data.days[d]);
  return { started_at: startedAt, since: data.since, counters: sorted(data.total), days };
}

export function loadMetrics(file: string | undefined): void {
  if (!file) return;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as Partial<Saved>;
    data = { since: saved.since ?? data.since, total: saved.total ?? {}, days: saved.days ?? {} };
  } catch {
    // файла ещё нет: начинаем с нуля
  }
}

export function saveMetrics(file: string | undefined): void {
  if (!file) return;
  const days = Object.keys(data.days).sort();
  for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete data.days[d];
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + ".tmp", JSON.stringify(data));
    renameSync(file + ".tmp", file);
  } catch (error) {
    console.error("metrics save failed:", error instanceof Error ? error.message : "unknown");
  }
}

export function resetMetricsForTests(): void {
  data = { since: new Date().toISOString(), total: {}, days: {} };
}
