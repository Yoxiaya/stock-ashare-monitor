import type { CandleBar } from '@/shared/kline';
import type { CostPoint } from '@/shared/positions';

const PADDING = 0.05;
// 对照日线时按有记录的日期排列，日内保留每笔操作的先后，收盘价放在当天末尾。
function timeline(points: CostPoint[], bars: CandleBar[]) {
  if (!bars.length) return { slots: points.map((_, index) => index), prices: [], length: points.length };
  const days = [
    ...new Set([...points.map(point => point.trade.day), ...bars.map(bar => bar.tradingDate)]),
  ].toSorted();
  const offsets = new Map(days.map((day, index) => [day, index]));
  const positions = new Map(points.map((point, index) => [point.trade.day, index]));
  const starts = new Map(points.map((point, index) => [point.trade.day, index] as const).toReversed());
  const slots = points.map(({ trade }, index) => {
    const first = starts.get(trade.day)!;
    return offsets.get(trade.day)! + (index - first + 1) / (positions.get(trade.day)! - first + 2);
  });
  const prices = bars.map(bar => ({ slot: offsets.get(bar.tradingDate)! + 1, bar }));
  return { slots, prices, length: days.length + 1 };
}

function priceScale(values: number[]) {
  const min = values.reduce((low, price) => Math.min(low, price), Infinity);
  const max = values.reduce((high, price) => Math.max(high, price), -Infinity);
  const top = 23,
    bottom = 86;
  const y = (value: number) =>
    max === min ? (top + bottom) / 2 : bottom - ((value - min) / (max - min)) * (bottom - top);
  const ticks = max === min ? [max] : [max, (max + min) / 2, min];
  return { y, ticks: ticks.map(price => ({ price, y: y(price) })) };
}

export function buildPlot(points: CostPoint[], bars: CandleBar[], showCost: boolean) {
  const time = timeline(points, bars);
  const values = showCost ? points.flatMap(point => (point.after == null ? [] : [point.after])) : [];
  const { y, ticks } = priceScale([...values, ...bars.map(bar => bar.close)]);
  const x = (slot: number) =>
    time.length === 1 ? 50 : 100 * (PADDING + ((1 - 2 * PADDING) * slot) / (time.length - 1));
  const fills = points.map((point, index) => ({
    point,
    x: x(time.slots[index]),
    y: y(point.after ?? point.before!),
  }));
  const prices = time.prices.map(({ slot, bar }) => ({ bar, x: x(slot), y: y(bar.close) }));
  const steps = fills.map(({ x, y }, index) => (index ? 'H' + x + 'V' + y : 'M' + x + ' ' + y)).join(' ');
  const last = fills[fills.length - 1];
  const end = last.point.after == null ? last.x : 100 * (1 - PADDING);
  const costPath = (time.length === 1 ? 'M5 ' + last.y : steps) + ' H' + end;
  return { fills, prices, ticks, costPath };
}
export type Plot = ReturnType<typeof buildPlot>;
