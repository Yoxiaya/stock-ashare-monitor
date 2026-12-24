import { periodStart, type ChartPeriod } from '@/shared/kline';
import { chinaClock } from '@/shared/domain';
import type { Trade } from './types';

export type TradeBucket = Partial<Record<'buy' | 'sell', { quantity: number; cash: number }>>;

// 使用实际存在的时间点，缺失的 K 线不能把标记吸附到其他交易日。
export function tradeBuckets(trades: Trade[], period: ChartPeriod, times: number[]) {
  const buckets = new Map<number, TradeBucket>();
  if (!trades.length || !times.length) return buckets;
  const available = new Set(times);
  for (const trade of trades) {
    if (trade.kind === 'opening') continue;
    let time = periodStart(period, trade.at);
    if (period === 'intraday') {
      let left = 0,
        right = times.length;
      while (left < right) {
        const mid = (left + right) >>> 1;
        if (times[mid] < time) left = mid + 1;
        else right = mid;
      }
      const nearest =
        left === times.length || (left && time - times[left - 1] < times[left] - time)
          ? times[left - 1]
          : times[left];
      if (Math.abs(nearest - time) > 60000 || chinaClock(nearest).date !== trade.day) continue;
      time = nearest;
    }
    if (!available.has(time)) continue;
    const bucket: TradeBucket = buckets.get(time) ?? {};
    const side = bucket[trade.kind] ?? { quantity: 0, cash: 0 };
    side.quantity += trade.quantity;
    side.cash += trade.price * trade.quantity;
    bucket[trade.kind] = side;
    buckets.set(time, bucket);
  }
  return buckets;
}
