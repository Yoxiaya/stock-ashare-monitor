import type { ChartSeries } from '@/renderer/features/chart/types';
import { priceDigits } from '@/shared/domain';
import { useEffect } from 'react';
import type { ChartPrefs } from '@/shared/chart-prefs';

import { ChartController } from '@/renderer/features/chart/core/ChartController';
import { horizontalLines } from '@/renderer/store/store';

import type { ChartInstance } from './useChartInstance';
export function useChartRender(
  { controllerRef, hVersion }: ChartInstance,
  series: ChartSeries,
  prefs: ChartPrefs,
  symbol: string,
  reference: number | null,
  currentPrice: number | null,
  restoreViewport: (controller: ChartController, times: number[]) => void,
) {
  const { times, cost, points, bars, overlayLines, subLines, markers } = series;
  const { period } = prefs;
  const digits = priceDigits(symbol);
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (period === 'intraday') controller.series.renderIntraday(points, reference, prefs);
    else controller.series.renderCandles(period, bars, reference, prefs);
    controller.setOverlays(overlayLines);
    controller.setSubs(subLines);

    restoreViewport(controller, times);
  }, [controllerRef, period, points, reference, prefs, bars, overlayLines, subLines, times, restoreViewport]);

  useEffect(() => {
    controllerRef.current?.series.costLine.setPrice(cost, series.historyCosts);
  }, [controllerRef, cost, series.historyCosts]);
  useEffect(() => {
    controllerRef.current?.series.setTradeMarkers(markers);
  }, [controllerRef, markers]);
  useEffect(() => {
    if (currentPrice != null) controllerRef.current?.series.setQuotePrice(currentPrice, reference);
  }, [controllerRef, currentPrice, reference, bars, points, prefs]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setHLines(
      (horizontalLines.get(symbol) ?? []).map(line => ({
        id: line.id,
        price: line.price,
        color: '#8A94A6',
        label: '线 ¥' + line.price.toFixed(digits),
        dashed: false,
        axisLabel: false,
      })),
    );
  }, [controllerRef, hVersion, symbol, digits, bars]);
}
