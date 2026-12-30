import type { LinePoints, ChartSeries, ChartHover } from '@/renderer/features/chart/types';
import { compareCost } from './cost';
import { chartChange } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { sharesText } from '@/renderer/format';
import { pointTime, toTimeOf, sameTime, upDownColor } from './series';
import { SUB_LABEL } from './indicator-labels';
function changeBase(
  { bars }: ChartSeries,
  index: number,
  period: ChartPrefs['period'],
  reference: number | null,
) {
  const bar = bars[index];
  if (!bar) return reference;
  return period === '1d' ? bar.prevClose : (bars[index - 1]?.close ?? bar.prevClose);
}
export function selectReadout(
  series: ChartSeries,
  prefs: ChartPrefs,
  hover: ChartHover | null,
  reference: number | null,
  digits: number,
) {
  const { bars, points, buckets } = series;
  const { period } = prefs;
  const selectedTime = prefs.crosshair ? hover?.time : undefined;
  const barIndex =
    selectedTime == null
      ? bars.length - 1
      : bars.findIndex(bar => sameTime(toTimeOf(period, bar), selectedTime));
  const currentBar = bars[barIndex];
  const currentPoint =
    selectedTime == null ? null : points.find(point => pointTime(point.t) === selectedTime);
  const marker = hover?.marker;
  const markerDetail = marker ? buckets.get(marker.time)?.[marker.side] : undefined;
  const bucket = buckets.get(currentPoint?.t ?? currentBar?.time ?? -1);
  const hoverPrice = currentBar?.close ?? currentPoint?.p;
  const historicalCost = series.historyCosts?.[currentPoint ? points.indexOf(currentPoint) : barIndex]?.value;
  const base = changeBase(series, barIndex, period, reference);
  const currentChange = hoverPrice == null ? null : chartChange(hoverPrice, base);
  const changeColor = !currentChange?.delta ? undefined : upDownColor(prefs, currentChange.delta > 0);
  const target =
    selectedTime ??
    (currentBar ? toTimeOf(period, currentBar) : points.length ? pointTime(points.at(-1)!.t) : null);
  const { legendOverlay, paneLegends } = selectLegends(series, target, digits);
  // 图表库的第 0 个窗格是主图，副图按展示顺序从 1 开始。
  const hoveredIndicators = hover?.paneIndex ? (paneLegends[hover.paneIndex - 1] ?? []) : [];

  return {
    selectedTime,
    currentBar,
    currentPoint,
    bucket,
    markerDetail,
    hoverPrice,
    historicalCost,
    costChange: compareCost(series.historyCosts ? (historicalCost ?? null) : series.cost, hoverPrice),
    currentChange,
    changeColor,
    legendOverlay,
    legendSub: paneLegends.flat(),
    hoveredIndicators,
  };
}
export type ChartReadout = ReturnType<typeof selectReadout>;

function selectLegends(
  { overlayLines, subLines }: ChartSeries,
  target: LinePoints['data'][number]['time'] | null,
  digits: number,
) {
  function legendValue(data: LinePoints['data'], volume = false) {
    const point = target == null ? undefined : data.find(item => sameTime(item.time, target));
    return !point ? '—' : volume ? sharesText(point.value) : point.value.toFixed(digits);
  }
  const legendOverlay = overlayLines.map(line => ({ ...line, value: legendValue(line.data) }));
  const paneLegends = subLines.map(spec => [
    ...spec.histograms.map(hist => ({
      label: SUB_LABEL[spec.kind],
      color: '#A9B2C1',
      value: legendValue(hist.data, spec.kind === 'vol'),
    })),
    ...spec.lines.map(line => ({
      label: line.label,
      color: line.color,
      value: legendValue(line.data, spec.kind === 'vol' || spec.kind === 'obv'),
    })),
  ]);
  return { legendOverlay, paneLegends };
}
