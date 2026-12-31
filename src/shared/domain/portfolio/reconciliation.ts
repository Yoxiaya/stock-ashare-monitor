import { feeStatus } from './fee-report';
import { money } from './money';
import type { PositionBook, Trade } from './types';
import type { FundsSummary } from './funds';

export const reviewFilters = ['全部', '费用待补', '费用预估', '时间待确认'] as const;
export type ReviewFilter = (typeof reviewFilters)[number];
function tradeIssues(trade: Trade) {
  if (trade.kind === 'opening') return [];
  const fee = feeStatus(trade);
  const issues: ReviewFilter[] = fee === 'pending' ? ['费用待补'] : fee === 'estimated' ? ['费用预估'] : [];
  // 定位只改图中位置，不能替代用户确认的账本时间。
  return trade.timing?.source === 'manual' ? issues : [...issues, '时间待确认' as const];
}
export function pendingTrades(books: PositionBook[]) {
  return books
    .flatMap(book => book.trades.map(trade => ({ book, trade, issues: tradeIssues(trade) })))
    .filter(row => row.issues.length)
    .toSorted((left, right) => right.trade.at - left.trade.at);
}
export function hasPendingTrades(books: PositionBook[]) {
  return books.some(book => book.trades.some(trade => tradeIssues(trade).length > 0));
}
type Balances = Pick<FundsSummary, 'cash' | 'total'>;
function compareBalance(local: number | null, broker: number | null) {
  const difference = local === null || broker === null ? null : money(broker - local);
  return { local, broker, difference };
}
export function reconcileBalances(local: Balances, broker: { total: number | null; cash: number | null }) {
  const total = compareBalance(local.total, broker.total);
  const cash = compareBalance(local.cash, broker.cash);
  // 可用资金不一定等于全部现金，剩余差额不能直接当作股票市值错误。
  const residual =
    total.difference === null || cash.difference === null ? null : money(total.difference - cash.difference);
  return { total, cash, residual };
}
