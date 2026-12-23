import { quotePermissionDenied } from '../../../shared/domain';
import { object } from './feed';

const pollMs = 4_000;
const retryMs = 60_000;
const maxBatch = 400;

export class QuotePolling {
  private readonly next = new Map<string, number>();
  private blockedUntil = 0;

  ready(now: number) {
    return now >= this.blockedUntil;
  }

  sync(subscriptions: Record<string, string>) {
    for (const symbol of this.next.keys()) {
      if (subscriptions[symbol] !== quotePermissionDenied) this.next.delete(symbol);
    }
  }

  take(subscriptions: Record<string, string>, trading: boolean, now: number) {
    if (!this.ready(now)) return [];
    // 只在首次被拒时允许盘外补查。优先处理等待最久的股票，避免大列表尾部一直轮不到。
    const due = Object.keys(subscriptions)
      .filter(symbol => {
        const nextAt = this.next.get(symbol);
        return (
          subscriptions[symbol] === quotePermissionDenied && (nextAt == null || (trading && now >= nextAt))
        );
      })
      .sort((a, b) => (this.next.get(a) ?? 0) - (this.next.get(b) ?? 0))
      .slice(0, maxBatch);
    for (const symbol of due) this.next.set(symbol, now + pollMs);
    return due;
  }

  failed(symbols: string[], startedAt: number, now: number) {
    for (const symbol of symbols) {
      if (this.next.get(symbol) === startedAt + pollMs) {
        this.next.set(symbol, this.ready(now) ? now + retryMs : this.blockedUntil);
      }
    }
  }

  // 同一 stock-quote 接口的自选、分组和订阅补查共用限频等待时间。
  async read(response: Response, now = Date.now) {
    const body = response.ok ? object(await response.json()) : {};
    const code = body.ret_code ?? body.code;
    if (
      response.status === 429 ||
      code === -11 ||
      code === -13 ||
      object(body.error).code === 'rate_limited'
    ) {
      const seconds = Number(response.headers.get('Retry-After'));
      const wait = Number.isSafeInteger(seconds) && seconds > 0 ? Math.max(pollMs, seconds * 1000) : retryMs;
      this.blockedUntil = Math.max(this.blockedUntil, now() + wait);
    }
    if (!response.ok || code !== 0 || object(body.error).code === 'rate_limited')
      throw new Error('行情查询失败');
    return object(body.data);
  }
}
