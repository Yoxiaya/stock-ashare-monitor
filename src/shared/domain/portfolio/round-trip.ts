import type { Trade, PositionBook } from './types';
import { money } from './money';
export function needsFee(t: Trade) {
  // 旧版本会把空白和显式零都写成 0。
  return t.kind !== 'opening' && (t.feePending ?? t.fee === 0);
}

interface MatchedLot {
  buy: Trade;
  sell: Trade;
  quantity: number;
  gross: number;
  fees: number;
  pending: boolean;
}

// 两边各自按成交顺序推进，只把尚未配对的余量带到下一笔。
export function* matchedLots(trades: Trade[]): Generator<MatchedLot> {
  const buys = trades.filter(trade => trade.kind === 'buy');
  const sells = trades.filter(trade => trade.kind === 'sell');
  let buyIndex = 0,
    sellIndex = 0;
  let bought = 0,
    sold = 0;
  while (buyIndex < buys.length && sellIndex < sells.length) {
    const buy = buys[buyIndex];
    const sell = sells[sellIndex];
    if (buy.day === sell.day) {
      const quantity = Math.min(buy.quantity - bought, sell.quantity - sold);
      yield {
        buy,
        sell,
        quantity,
        gross: (sell.price - buy.price) * quantity,
        fees: quantity * (buy.fee / buy.quantity + sell.fee / sell.quantity),
        pending: needsFee(buy) || needsFee(sell),
      };
      bought += quantity;
      sold += quantity;
    }
    if (buy.day < sell.day || bought === buy.quantity) {
      buyIndex++;
      bought = 0;
    }
    if (sell.day < buy.day || sold === sell.quantity) {
      sellIndex++;
      sold = 0;
    }
  }
}

export function roundTrips(book: PositionBook) {
  const days = new Map<
    string,
    { quantity: number; gross: number; fees: number; pending: boolean; net: number }
  >();
  for (const lot of matchedLots(book.trades)) {
    const key = lot.buy.day;
    const day = days.get(key);
    const gross = (day?.gross ?? 0) + lot.gross;
    const fees = (day?.fees ?? 0) + lot.fees;
    days.set(key, {
      quantity: (day?.quantity ?? 0) + lot.quantity,
      gross,
      fees,
      pending: !!day?.pending || lot.pending,
      net: money(gross - fees),
    });
  }
  return new Map(
    Array.from(days, ([key, day]) => [key, { ...day, gross: money(day.gross), fees: money(day.fees) }]),
  );
}
