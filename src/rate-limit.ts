// Фиксированное окно на ключ (IP или «all»). Хранится в памяти одной копии
// сервера; при нескольких копиях лимит считается на каждую.

export class RateLimiter {
  private windows = new Map<string, { start: number; used: number }>();

  constructor(private readonly limit: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}

  take(key: string): boolean {
    const t = this.now();
    let w = this.windows.get(key);
    if (!w || t - w.start >= this.windowMs) {
      w = { start: t, used: 0 };
      this.windows.set(key, w);
      if (this.windows.size > 50_000) this.sweep(t);
    }
    if (w.used >= this.limit) return false;
    w.used++;
    return true;
  }

  private sweep(t: number): void {
    for (const [k, w] of this.windows) if (t - w.start >= this.windowMs) this.windows.delete(k);
  }
}
