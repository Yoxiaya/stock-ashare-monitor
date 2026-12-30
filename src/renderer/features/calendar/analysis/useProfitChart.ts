import { useEffect, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
} from 'lightweight-charts';
import type { MouseEventParams } from 'lightweight-charts';
import type { ProfitPoint } from '@/shared/positions';
import { palette } from '@/renderer/features/chart/core/theme';

function createProfitChart(container: HTMLElement, large: boolean) {
  return createChart(container, {
    autoSize: true,
    layout: {
      attributionLogo: false,
      background: { type: ColorType.Solid, color: palette.bg },
      textColor: palette.muted,
      fontSize: 10,
    },
    grid: { vertLines: { visible: false }, horzLines: { color: palette.grid } },
    leftPriceScale: { visible: false },
    rightPriceScale: { visible: large, borderVisible: false },
    timeScale: {
      borderVisible: false,
      fixLeftEdge: true,
      fixRightEdge: true,
      minBarSpacing: 0.01,
      lockVisibleTimeRangeOnResize: true,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      horzLine: { visible: false, labelVisible: false },
      vertLine: { labelVisible: false, color: palette.accent },
    },
    handleScale: false,
    handleScroll: false,
    localization: { locale: 'zh-CN' },
  });
}
function drawSeries(chart: ReturnType<typeof createProfitChart>, points: ProfitPoint[], daily: boolean) {
  const common = { priceLineVisible: false, lastValueVisible: false };
  if (daily) {
    const bars = chart.addSeries(HistogramSeries, common);
    bars.setData(
      points.map(({ day, daily: value }) => ({
        time: day,
        value,
        color: value > 0 ? palette.up : palette.down,
      })),
    );
  } else {
    const line = chart.addSeries(AreaSeries, {
      ...common,
      lineWidth: 2,
      lineColor: palette.accent,
      topColor: '#568ed249',
      bottomColor: '#568ed201',
      pointMarkersVisible: points.length <= 2,
    });
    line.setData(points.map(({ day, total }) => ({ time: day, value: total })));
    if (points.some(point => point.total <= 0) && points.some(point => point.total >= 0)) {
      line.createPriceLine({
        price: 0,
        color: palette.muted,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      });
    }
  }
  chart.timeScale().fitContent();
}

export function useProfitChart(points: ProfitPoint[], daily: boolean, large: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; left: boolean } | null>(null);
  const [selection, select] = useState('');
  useEffect(() => {
    const container = ref.current;
    if (!container || !points.length) return;
    const chart = createProfitChart(container, large);
    drawSeries(chart, points, daily);
    function move({ logical, point }: MouseEventParams) {
      setHover(
        logical == null || !point
          ? null
          : { index: Math.round(logical), left: point.x > chart.timeScale().width() / 2 },
      );
    }
    function click({ logical }: MouseEventParams) {
      const entry = logical == null ? null : points[Math.round(logical)];
      if (entry) select(entry.day);
    }
    chart.subscribeCrosshairMove(move);
    chart.subscribeClick(click);
    return () => {
      chart.unsubscribeCrosshairMove(move);
      chart.unsubscribeClick(click);
      chart.remove();
      setHover(null);
    };
  }, [points, daily, large]);
  return { ref, hover, select, selected: points.find(point => point.day === selection) };
}
