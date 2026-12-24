import type { CandleBar, ChartPeriod } from '@/shared/kline';
import { minuteClock } from '@/renderer/format';

const isDailyPlus = (period: ChartPeriod) => period === '1d' || period === '1w' || period === '1M';

export function timeText(period: ChartPeriod, bar: CandleBar): string {
  if (isDailyPlus(period)) return bar.tradingDate;
  return bar.tradingDate.slice(5) + ' ' + minuteClock.format(bar.time);
}
