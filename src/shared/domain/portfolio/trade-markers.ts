import { periodStart, type ChartPeriod } from '@/shared/kline';
import { chinaClock } from '../market';
import type { Trade } from './types';
import { applyTradeCost, type CostBasis } from './valuation';
import { matchedLots, needsFee } from './round-trip';
import { money } from './money';

export type TradeSide = 'buy' | 'sell';
interface PairSummary {
  quantity: number;
  cash: number;
  gross: number;
  fees: number;
  estimated: boolean;
}
export interface MarkerDetail {
  quantity: number;
  cash: number;
  count: number;
  first: Trade;
  last: Trade;
  fee: number;
  pending: boolean;
  estimated: boolean;
  averageAfter: number | null;
  pair?: PairSummary;
}
export type TradeBucket = Partial<Record<TradeSide, MarkerDetail>>;
const MAX_POINT_DISTANCE_MS = 60000;

function nearestPoint(times: number[], time: number, day: string) {
  let left = 0,
    right = times.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (times[middle] < time) left = middle + 1;
    else right = middle;
  }
  const nearest =
    left === times.length || (left && time - times[left - 1] < times[left] - time)
      ? times[left - 1]
      : times[left];
  if (Math.abs(nearest - time) > MAX_POINT_DISTANCE_MS || chinaClock(nearest).date !== day) return;
  return nearest;
}

export function markerTime(trade: Trade, period: ChartPeriod, times: number[]) {
  const start = periodStart(period, trade.timing?.at ?? trade.at);
  return period === 'intraday' ? nearestPoint(times, start, trade.day) : start;
}
function pairedTrades(trades: Trade[]) {
  const pairs = new Map<Trade, PairSummary>();
  for (const lot of matchedLots(trades)) {
    const estimated = lot.pending || lot.buy.feeSource === 'estimated' || lot.sell.feeSource === 'estimated';
    for (const trade of [lot.buy, lot.sell]) {
      const other = trade === lot.buy ? lot.sell : lot.buy;
      const pair = {
        quantity: lot.quantity,
        cash: other.price * lot.quantity,
        gross: lot.gross,
        fees: lot.fees,
        estimated,
      };
      pairs.set(trade, combinePairs(pair, pairs.get(trade)));
    }
  }
  return pairs;
}

function combinePairs(pair: PairSummary, previous?: PairSummary): PairSummary {
  if (!previous) return pair;
  return {
    quantity: previous.quantity + pair.quantity,
    cash: previous.cash + pair.cash,
    gross: previous.gross + pair.gross,
    fees: previous.fees + pair.fees,
    estimated: previous.estimated || pair.estimated,
  };
}
export function pairedNet(pair: PairSummary) {
  return money(pair.gross - pair.fees);
}

function addFill(
  previous: MarkerDetail | undefined,
  trade: Trade,
  averageAfter: number | null,
  pair?: PairSummary,
): MarkerDetail {
  return {
    quantity: (previous?.quantity ?? 0) + trade.quantity,
    cash: (previous?.cash ?? 0) + trade.price * trade.quantity,
    count: (previous?.count ?? 0) + 1,
    first: previous?.first ?? trade,
    last: trade,
    fee: (previous?.fee ?? 0) + trade.fee,
    pending: !!previous?.pending || needsFee(trade),
    estimated: !!previous?.estimated || trade.feeSource === 'estimated',
    averageAfter,
    pair: pair ? combinePairs(pair, previous?.pair) : previous?.pair,
  };
}

export function tradeBuckets(trades: Trade[], period: ChartPeriod, times: number[]) {
  const buckets = new Map<number, TradeBucket>();
  if (!trades.length || !times.length) return buckets;
  const available = new Set(times);
  const pairs = pairedTrades(trades);
  let basis: CostBasis = { quantity: 0, cost: 0 };
  for (const trade of trades) {
    // 期初及视口外的成交也会影响当时的成本。
    const after = applyTradeCost(basis, trade);
    basis = after;
    if (trade.kind === 'opening') continue;
    const time = markerTime(trade, period, times);
    if (time == null || !available.has(time)) continue;
    const bucket = buckets.get(time) ?? {};
    const detail = addFill(
      bucket[trade.kind],
      trade,
      after.quantity ? after.average : null,
      pairs.get(trade),
    );
    buckets.set(time, { ...bucket, [trade.kind]: detail });
  }
  return buckets;
}
