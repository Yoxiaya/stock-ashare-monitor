import type { ControllerHooks, ChartHover, ContextTarget } from '@/renderer/features/chart/types';
import { priceDigits } from '@/shared/domain';
import { useEffect, useRef, useState } from 'react';
import type { ChartPrefs } from '@/shared/chart-prefs';

import { ChartController } from '@/renderer/features/chart/core/ChartController';
import { toggleChart, horizontalLines } from '@/renderer/store/store';
export function useChartInstance(
  symbol: string,
  big: boolean,
  prefs: ChartPrefs,
  onRange: ControllerHooks['onRange'],
) {
  const digits = priceDigits(symbol);
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ChartController | null>(null);

  const [hover, setHover] = useState<ChartHover | null>(null);
  const [menu, setMenu] = useState<ContextTarget | null>(null);
  const initialPrefs = useRef(prefs);
  const [hVersion, setHVersion] = useState(0);
  const onRangeRef = useRef(onRange);
  onRangeRef.current = onRange;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const instance = new ChartController(
      container,
      initialPrefs.current,
      !big,
      {
        onLegend: params => setHover(resolveHover(params, instance, container)),
        onRange: (range, lastIndex) => onRangeRef.current(range, lastIndex),
        onContext: info => setMenu(resolveContext(info, instance)),
        onHLineDrag: (id, price) => {
          horizontalLines.set(
            symbol,
            (horizontalLines.get(symbol) ?? []).map(line => (line.id === id ? { ...line, price } : line)),
          );
          setHVersion(value => value + 1);
        },
        onPlotDoubleClick: () => void toggleChart(big),
      },
      digits,
    );
    controllerRef.current = instance;
    return () => {
      instance.remove();
      controllerRef.current = null;
    };
  }, [symbol, big, digits]);
  useEffect(() => {
    controllerRef.current?.applyPrefs(prefs, !big);
  }, [prefs, big]);

  return { hover, menu, setMenu, containerRef, controllerRef, hVersion, setHVersion };
}
export type ChartInstance = ReturnType<typeof useChartInstance>;

function resolveHover(
  params: Parameters<ControllerHooks['onLegend']>[0],
  instance: ChartController,
  container: HTMLElement,
): ChartHover | null {
  if (!params?.point || params.time == null) return null;
  const frame = container.parentElement ?? container;
  const x = container.offsetLeft + params.point.x + instance.chart.priceScale('left').width();
  const paneIndex = params.paneIndex ?? 0;
  const pane = instance.chart.panes()[paneIndex]?.getHTMLElement();
  const paneTop = pane ? pane.getBoundingClientRect().top - container.getBoundingClientRect().top : 0;
  const y = paneTop + params.point.y;
  const marker = paneIndex === 0 ? instance.series.tradeLayer.labelAt(params.point) : undefined;
  return { marker, time: params.time, x, y, left: x > frame.clientWidth / 2, paneIndex };
}

function resolveContext(info: ContextTarget, instance: ChartController) {
  const rect = instance.container.getBoundingClientRect();
  const x = info.x - rect.left;
  const marker = instance.series.tradeLayer.labelAt({
    x: x - instance.chart.priceScale('left').width(),
    y: info.y - rect.top,
  });
  if (!marker && info.price == null && !info.lineId) return null;
  return { ...info, marker, tradingDate: instance.series.tradingDateAt(x) };
}
