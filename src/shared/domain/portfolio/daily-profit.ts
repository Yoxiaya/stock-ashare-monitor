import { chinaClock, type Quote } from '@/shared/domain';
import type { Trade, PositionBook } from './types';
import { money, rate } from './money';
import { positionValue, summarizePositions } from './valuation';
export interface DailyProfit {
  day: string;
  daily: number;
  pct: number | null;
  base?: number;
  at: number;
  closed: boolean;
  items: { symbol: string; name: string; daily: number }[];
}

// 只归档完整的组合，缺报价时不能把已有部分当成整日盈亏。
export function dailyProfit(
  books: PositionBook[],
  quotes: Record<string, Quote>,
  now: number,
  live: boolean,
) {
  const { date: day, weekend, minute } = chinaClock(now);
  if (live && (weekend || minute < 570)) return null;
  const rows = books
    .map(book => ({ ...positionValue(book, quotes[book.symbol], day), book }))
    .filter(row => row.quantity || row.traded);
  if (!rows.length) return null;
  const { daily, dailyPct } = summarizePositions(rows);
  if (daily == null) return null;
  let closed = live && minute >= 900;
  let at = 0;
  for (const row of rows) {
    if (row.quantity) {
      const quote = quotes[row.symbol];
      const time = chinaClock(quote.at).minute;
      if (live && time < 570) return null;
      if (time < 900) closed = false;
      at = Math.max(at, quote.at);
    }
    at = Math.max(at, row.book.trades.at(-1)!.at);
  }
  const items = rows.map(row => ({ symbol: row.symbol, name: row.book.name, daily: row.daily! }));
  const base = rows.reduce((sum, row) => sum + (row.base ?? 0), 0);
  return { day, daily, pct: dailyPct, base, at, closed, items } satisfies DailyProfit;
}

// 补费用只修正成交日现金流，不用今天的报价重算历史市值。
export function adjustProfitFee(record: DailyProfit, symbol: string, old: Trade, next: Trade) {
  const delta = next.fee - old.fee;
  if (
    !delta ||
    record.day !== old.day ||
    old.kind !== next.kind ||
    old.kind === 'opening' ||
    !record.items.some(item => item.symbol === symbol)
  )
    return record;
  const base = record.base ?? (record.pct ? (record.daily * 100) / record.pct : undefined);
  const newBase = base == null ? undefined : base + (old.kind === 'buy' ? delta : 0);
  const daily = money(record.daily - delta);
  const items = record.items.map(item =>
    item.symbol === symbol ? { ...item, daily: money(item.daily - delta) } : item,
  );
  return { ...record, items, daily, base: newBase, pct: rate(daily, newBase ?? 0) };
}
