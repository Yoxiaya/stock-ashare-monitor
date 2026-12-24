import type { LogicalRange, SeriesMarker, Time } from 'lightweight-charts';
import type { CandleBar, ChartPeriod } from '@/shared/kline';
import { palette, toChartTime } from '@/renderer/features/chart/core/theme';

import type { TradeMarker } from '@/renderer/features/chart/types';

export function visibleExtremes(
  bars: CandleBar[],
  trades: TradeMarker[],
  range: LogicalRange | null,
  period: ChartPeriod,
  digits: number,
) {
  if (!range || !bars.length) return [];

  const from = Math.max(0, Math.floor(range.from));
  const to = Math.min(bars.length - 1, Math.ceil(range.to));
  if (to <= from) return [];
  let high = bars[from];
  let low = bars[from];
  for (let index = from; index <= to; index++) {
    if (bars[index].high > high.high) high = bars[index];
    if (bars[index].low < low.low) low = bars[index];
  }
  const markers: SeriesMarker<Time>[] = [
    {
      time: toChartTime(period, high.time, high.tradingDate),
      position: 'aboveBar',
      color: palette.muted,
      shape: 'arrowDown',
      text: high.high.toFixed(digits),
    },
    {
      time: toChartTime(period, low.time, low.tradingDate),
      position: 'belowBar',
      color: palette.muted,
      shape: 'arrowUp',
      text: low.low.toFixed(digits),
    },
  ];
  if (trades.some(trade => bars[trade.index] === high)) return markers.slice(1);
  return high.time <= low.time ? markers : markers.toReversed();
}
