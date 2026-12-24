import { chinaClock, type Quote } from '@/shared/domain';
import type { PositionBook } from './types';
import { money, rate } from './money';
export function positionValue(book: PositionBook, quote: Quote | undefined, day: string) {
  let quantity = 0;
  let cost = 0;
  let opening = 0;
  let bought = 0;
  let sold = 0;
  let traded = false;
  const currentQuote = quote && chinaClock(quote.at).date === day;
  let previous = currentQuote ? quote.prevClose : null;
  for (const t of book.trades) {
    const today = t.day === day;
    const cash = t.quantity * t.price;
    if (today && t.previousClose != null && !previous) previous = t.previousClose;
    if (t.kind === 'sell') {
      const netProceeds = cash - t.fee;
      quantity -= t.quantity;
      // 部分卖出的盈亏摊入余仓，清仓后不带入下一轮持仓。
      cost = quantity === 0 ? 0 : cost - netProceeds;
      if (today) sold += netProceeds;
    } else {
      cost += cash + t.fee;
      quantity += t.quantity;
      if (today && t.kind === 'buy') bought += cash + t.fee;
    }
    if (today && t.kind !== 'opening') traded = true;
    else if (today) opening += t.quantity;
    else opening = quantity;
  }
  const price = quote && quote.price > 0 && Number.isFinite(quote.price) ? quote.price : null;
  const value = !quantity ? 0 : price == null ? null : money(quantity * price);
  const floating = value == null ? null : money(value - cost);
  // 当日损益按持仓市值变化和交易现金流计算，部分卖出和清仓也计入。
  const base = opening && !(previous && previous > 0) ? null : opening * (previous ?? 0) + bought;
  const current = !quantity || currentQuote;
  const daily = base == null || value == null || !current ? null : money(value + sold - base);
  return {
    symbol: book.symbol,
    quantity,
    traded,
    opening,
    previous,
    price,
    cost,
    average: quantity ? cost / quantity : 0,
    value,
    floating,
    returnPct: rate(floating, cost),
    daily,
    dailyPct: rate(daily, base ?? 0),
    base,
  };
}

export type PositionValue = ReturnType<typeof positionValue>;

export function summarizePositions(rows: PositionValue[]) {
  const relevant = rows.filter(row => row.quantity || row.traded);
  const sum = (key: 'value' | 'daily' | 'floating' | 'base') =>
    relevant.some(row => row[key] == null)
      ? null
      : money(relevant.reduce((n, row) => n + (row[key] ?? 0), 0));
  const cost = relevant.reduce((n, row) => n + row.cost, 0);
  const floating = sum('floating');
  const daily = sum('daily');
  return {
    value: sum('value'),
    floating,
    returnPct: rate(floating, cost),
    daily,
    dailyPct: rate(daily, sum('base') ?? 0),
  };
}
