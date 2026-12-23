import { quantityOf } from '../../shared/positions';
import type { Saved } from '../database/profile';

export function heldSymbols(saved: Saved) {
  return saved.positions.filter(book => quantityOf(book) > 0).map(book => book.symbol);
}

// 有持仓的股票自动订阅，清仓后仅保留流水和其他独立引用。
export function subscriptionTargets(saved: Saved): string[] {
  return [
    ...new Set([
      ...saved.stocks.filter(({ pinned }) => pinned).map(({ symbol }) => symbol),
      ...heldSymbols(saved),
    ]),
  ];
}

// 清理没有自选、分组、持仓引用的股票。
export function pruneStocks(saved: Saved) {
  const grouped = new Set(saved.groups.flatMap(({ symbols }) => symbols));
  const monitored = new Set(subscriptionTargets(saved));
  const removed = saved.stocks
    .filter(({ symbol, pinned }) => !pinned && !grouped.has(symbol) && !monitored.has(symbol))
    .map(({ symbol }) => symbol);
  if (removed.length) saved.stocks = saved.stocks.filter(({ symbol }) => !removed.includes(symbol));
  return removed;
}
