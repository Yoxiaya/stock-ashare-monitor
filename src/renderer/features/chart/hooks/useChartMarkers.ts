import { tradeBuckets } from '@/shared/positions';
import type { Logical } from 'lightweight-charts';
import { useMemo } from 'react';
import type { IntradayPoint } from '@/shared/domain';
import type { CandleBar, ChartPeriod } from '@/shared/kline';

import type { Trade } from '@/shared/positions';
import type { TradeMarker } from '@/renderer/features/chart/types';

export function useChartMarkers(
  period: ChartPeriod,
  bars: CandleBar[],
  points: IntradayPoint[],
  trades: Trade[] | undefined,
) {
  return useMemo(() => {
    const times = period === 'intraday' ? points.map(point => point.t) : bars.map(bar => bar.time);
    const buckets = tradeBuckets(trades ?? [], period, times);
    const markers = times.flatMap<TradeMarker>((time, index) => {
      const bucket = buckets.get(time);
      if (!bucket) return [];
      const price = period === 'intraday' ? points[index].p : bars[index].high;
      const sources = [bucket.buy, bucket.sell]
        .filter(detail => !!detail)
        .map(detail => detail.first.timing?.source);
      const style = sources.includes(undefined)
        ? 'auto'
        : sources.includes('estimated')
          ? 'estimated'
          : 'confirmed';
      return [{ style, time, index: index as Logical, price, hasBuy: !!bucket.buy, hasSell: !!bucket.sell }];
    });
    return { buckets, markers, times };
  }, [period, bars, points, trades]);
}
