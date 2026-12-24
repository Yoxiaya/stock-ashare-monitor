import type { LinePoints, SubKind, SubSpec } from '@/renderer/features/chart/types';
import { useMemo } from 'react';
import type { IntradayPoint } from '@/shared/domain';
import type { CandleBar } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { pointTime, mainOverlayLines, subSpecs, upDownColor } from '@/renderer/features/chart/utils/series';

const subOf = (prefs: ChartPrefs): SubKind[] => prefs.subs.map(sub => sub.type);

export function useChartIndicators(
  prefs: ChartPrefs,
  bars: CandleBar[],
  intradayPoints: IntradayPoint[] | undefined,

  maxSubs: number,
) {
  const period = prefs.period;
  const points = useMemo(() => {
    const bySecond = new Map<number, IntradayPoint>();
    for (const point of intradayPoints ?? []) bySecond.set(Math.floor(point.t / 1000), point);
    return [...bySecond.values()].toSorted((a, b) => a.t - b.t);
  }, [intradayPoints]);
  const overlayLines = useMemo<LinePoints[]>(() => {
    if (period !== 'intraday') return mainOverlayLines(prefs, bars, period);
    const data = points.flatMap(point =>
      point.average == null ? [] : [{ time: pointTime(point.t), value: point.average }],
    );
    return data.length ? [{ id: 'average', label: '均价', color: '#F6C26B', data }] : [];
  }, [prefs, bars, period, points]);
  const subLines = useMemo<SubSpec[]>(() => {
    if (period !== 'intraday') return subSpecs(prefs, bars, period, subOf(prefs), maxSubs);
    const data = points.flatMap((point, index) =>
      point.volume == null
        ? []
        : [
            {
              time: pointTime(point.t),
              value: point.volume,
              color: upDownColor(prefs, point.p >= (points[index - 1]?.p ?? point.p)),
            },
          ],
    );
    return data.length
      ? [{ kind: 'vol', histograms: [{ id: 'vol', color: '#69D7AD', data }], lines: [], guides: [] }]
      : [];
  }, [prefs, bars, period, points, maxSubs]);

  return { bars, points, overlayLines, subLines };
}
