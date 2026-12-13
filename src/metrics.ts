// Только счётчики: тексты пользователей не пишутся ни в логи, ни на диск.

const counters = new Map<string, number>();
const startedAt = new Date().toISOString();

export function count(name: string, by = 1): void {
  counters.set(name, (counters.get(name) ?? 0) + by);
}

export function snapshot(): { started_at: string; counters: Record<string, number> } {
  return { started_at: startedAt, counters: Object.fromEntries([...counters].sort()) };
}

export function resetMetricsForTests(): void {
  counters.clear();
}
