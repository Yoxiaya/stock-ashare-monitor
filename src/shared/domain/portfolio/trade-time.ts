import { chinaClock } from '../market';
import type { IntradayPoint } from '../detail';
import type { Trade, PositionBook, PositionCommand, TradeTiming } from './types';

export const timeLabels = {
  manual: '手动填写',
  located: '手动定位',
  estimated: '智能匹配',
  auto: '自动记录',
};
export function timeSource(trade: Trade) {
  return timeLabels[trade.timing?.source ?? 'auto'];
}
export function matchTradeMinutes(points: IntradayPoint[], day: string, price: number, cutoff: number) {
  if (!(price > 0)) return [];
  return points
    .filter(point => {
      if (
        !Number.isFinite(point.t) ||
        point.t > cutoff ||
        point.p <= 0 ||
        point.volume === 0 ||
        chinaClock(point.t).date !== day
      )
        return false;
      return price >= (point.low ?? point.p) && price <= (point.high ?? point.p);
    })
    .toSorted((left, right) => right.t - left.t);
}
function validateTime(value: number, day: string, limit: number) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > limit || chinaClock(value).date !== day)
    throw new Error('定位时间必须在同一交易日内，且不能晚于可用时间。');
}
export function applyTiming(
  trade: Trade,
  cmd: Extract<PositionCommand, { action: 'record' }>,
  original?: Trade,
): Trade {
  const recordedAt = trade.recordedAt ?? original?.at ?? trade.at;
  if (trade.kind === 'opening') {
    return trade.timing ? { ...trade, timing: undefined } : trade;
  }
  if (cmd.executionTime) return { ...trade, recordedAt, timing: { source: 'manual', at: trade.at } };
  if (cmd.estimatedAt !== undefined) {
    validateTime(cmd.estimatedAt, trade.day, recordedAt);
    return { ...trade, recordedAt, timing: { source: 'estimated', at: cmd.estimatedAt } };
  }
  if (original?.price !== trade.price && trade.timing?.source === 'estimated') {
    return { ...trade, timing: undefined };
  }
  return trade;
}
export function locateTrade(
  books: PositionBook[],
  book: PositionBook | undefined,
  id: string,
  at: number,
  now: number,
) {
  const trade = book?.trades.find(entry => entry.id === id);
  if (!book || !trade || trade.kind === 'opening') throw new Error('交易记录已变化，请重新打开图表。');
  validateTime(at, trade.day, now);
  const timing: TradeTiming = { source: 'located', at };
  const trades = book.trades.map(entry => (entry === trade ? { ...entry, timing } : entry));
  return books.map(item => (item === book ? { ...book, trades } : item));
}
