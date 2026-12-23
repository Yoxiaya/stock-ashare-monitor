import type { Trade, PositionBook } from './types';
import { money } from './money';
export function needsFee(t: Trade) {
  // 旧版本会把空白和显式零都写成 0。
  return t.kind !== 'opening' && (t.feePending ?? t.fee === 0);
}

export function roundTrips(book: PositionBook) {
  const days = new Map<
    string,
    { quantity: number; gross: number; fees: number; pending: boolean; net: number }
  >();
  const queue: { trade: Trade; remaining: number }[] = [];
  let head = 0;
  for (const trade of book.trades) {
    if (trade.kind === 'opening') continue;
    if (queue[head]?.trade.day !== trade.day) {
      queue.length = 0;
      head = 0;
    }
    let remaining = trade.quantity;
    while (remaining && queue[head] && queue[head].trade.kind !== trade.kind) {
      const lot = queue[head];
      const first = lot.trade;
      const matched = Math.min(lot.remaining, remaining);
      const day = days.get(trade.day) ?? { quantity: 0, gross: 0, fees: 0, pending: false, net: 0 };
      day.quantity += matched;
      day.gross += (trade.price - first.price) * (trade.kind === 'sell' ? 1 : -1) * matched;
      day.fees += matched * (trade.fee / trade.quantity + first.fee / first.quantity);
      day.pending ||= needsFee(first) || needsFee(trade);
      days.set(trade.day, day);
      lot.remaining -= matched;
      remaining -= matched;
      if (!lot.remaining) head++;
    }
    if (remaining) queue.push({ trade, remaining });
  }
  for (const day of days.values()) {
    day.net = money(day.gross - day.fees);
    day.gross = money(day.gross);
    day.fees = money(day.fees);
  }
  return days;
}
