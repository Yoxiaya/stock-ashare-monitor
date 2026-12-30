import { periodStart, type ChartPeriod } from '../../kline';
import { rate } from './money';
import { needsFee } from './round-trip';
import { groupTrips, tripStats } from './trip-analysis';
import type { Trade } from './types';
import { applyTradeCost } from './valuation';

// 以流水顺序为准，即使同一毫秒清仓再买也分属不同周期。
export function* holdingCycles(trades: Trade[]) {
  let start = 0;
  let quantity = 0;
  for (const [index, trade] of trades.entries()) {
    quantity += trade.kind === 'sell' ? -trade.quantity : trade.quantity;
    if (quantity) continue;
    yield { id: trade.id, closed: true, trades: trades.slice(start, index + 1) };
    start = index + 1;
  }
  if (start < trades.length) yield { id: trades[start].id, closed: false, trades: trades.slice(start) };
}

export interface CostPoint {
  trade: Trade;
  quantity: number;
  before: number | null;
  after: number | null;
  change: number | null;
}

function* costPoints(trades: Trade[]): Generator<CostPoint> {
  let basis = { quantity: 0, cost: 0 };
  for (const trade of trades) {
    const before = basis.quantity ? basis.cost / basis.quantity : null;
    const next = applyTradeCost(basis, trade);
    const after = next.quantity ? next.average : null;
    yield {
      trade,
      before,
      after,
      quantity: next.quantity,
      change: before == null || after == null ? null : after - before,
    };
    basis = next;
  }
}

export function costSummary(trades: Trade[]) {
  const points = [...costPoints(trades)];
  const first = points[0];
  const last = points.at(-1);
  if (!last || first.after == null) throw new Error('本轮没有有效的建仓记录。');
  // 清仓后成本不存在，复盘时对比最后一次持有时的成本。
  const final = last.after ?? last.before!;
  const change = final - first.after;
  const trips = tripStats(groupTrips(trades));
  return {
    points,
    initial: first.after,
    final,
    change,
    changePct: rate(change, first.after),
    peak: points.reduce((max, point) => Math.max(max, point.quantity), 0),
    trips,
    pending: trades.some(needsFee),
    estimated: trades.some(trade => trade.feeSource === 'estimated'),
  };
}

export type CostSummary = ReturnType<typeof costSummary>;
export interface HistoricalCost {
  value: number | null;
  cycle: number;
}

// 每根 K 线只反映该周期末的持仓状态。期初记录在录入日开盘前已持有。
export function historicalCosts(trades: Trade[], period: ChartPeriod, times: number[]): HistoricalCost[] {
  const points = [...costPoints(trades)];
  const starts = points.map(({ trade }) =>
    periodStart(trade.kind === 'opening' && !['1w', '1M'].includes(period) ? '1d' : period, trade.at),
  );
  let index = 0,
    cycle = 0;
  let value: number | null = null;
  return times.map(time => {
    while (index < points.length && starts[index] <= time) {
      const point = points[index++];
      if (point.before == null) cycle++;
      value = point.after;
    }
    return { value, cycle };
  });
}
