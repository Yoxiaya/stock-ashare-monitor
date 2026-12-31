import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
} from 'lightweight-charts';
import type { MarkerHit, TradeMarker } from '@/renderer/features/chart/types';
import { palette } from './theme';

const LABEL_SIZE = 14;
const RADIUS = LABEL_SIZE / 2;
const LIFT = 38;
const EDGE = 2;
const DOT_RADIUS = 2;
const MAX_MARGIN_SHARE = 0.32;

interface Position {
  x: number;
  y: number;
}

function drawLabel(context: CanvasRenderingContext2D, letter: string, color: string, x: number, y: number) {
  context.fillStyle = palette.bg;
  context.beginPath();
  context.roundRect(x - RADIUS, y - RADIUS, LABEL_SIZE, LABEL_SIZE, 3);
  context.fill();
  context.fillStyle = color;
  context.fillText(letter, x, y);
}

function markerLabels(marker: TradeMarker, label: Position): (Position & MarkerHit)[] {
  const buy = { ...label, time: marker.time, side: 'buy' as const };
  const sell = {
    ...label,
    time: marker.time,
    side: 'sell' as const,
    y: label.y - (marker.hasBuy ? LABEL_SIZE : 0),
  };
  return [...(marker.hasBuy ? [buy] : []), ...(marker.hasSell ? [sell] : [])];
}
function drawTrade(context: CanvasRenderingContext2D, marker: TradeMarker, point: Position, label: Position) {
  const color = marker.hasBuy ? palette.buy : palette.sell;
  context.strokeStyle = color;
  context.setLineDash(marker.style === 'confirmed' ? [] : [3, 3]);
  context.globalAlpha = marker.style === 'auto' ? 0.36 : 0.72;
  context.beginPath();
  context.moveTo(point.x, point.y);
  context.lineTo(label.x, label.y);
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;
  context.fillStyle = color;
  context.beginPath();
  context.arc(point.x, point.y, DOT_RADIUS, 0, Math.PI * 2);
  context.fill();
  const labels = markerLabels(marker, label);
  for (const item of labels)
    drawLabel(context, item.side === 'buy' ? 'B' : 'S', palette[item.side], item.x, item.y);
  return labels;
}

// 拐点两侧可能比成交点高很多，按标签覆盖的横向范围检查相邻走势。
function labelPosition(source: SeriesAttachedParameter, marker: TradeMarker, point: Position, width: number) {
  const { chart, series } = source;
  const inset = RADIUS + EDGE;
  const x = Math.max(inset, Math.min(point.x, width - inset));
  const scale = chart.timeScale();
  const from = scale.coordinateToLogical(x - inset);
  const to = scale.coordinateToLogical(x + inset);
  let y = point.y - LIFT;
  if (from != null && to != null) {
    for (let index = Math.max(0, Math.floor(from)); index <= Math.ceil(to); index++) {
      const bar = series.dataByIndex(index);
      if (!bar) continue;
      const price = 'high' in bar ? bar.high : 'value' in bar ? bar.value : null;
      const top = price == null ? null : series.priceToCoordinate(price);
      if (top != null) y = Math.min(y, top - inset);
    }
  }
  const minimum = inset + (marker.hasBuy && marker.hasSell ? LABEL_SIZE : 0);
  return { x, y: Math.max(minimum, y) };
}

export class TradeMarkerLayer implements ISeriesPrimitive, IPrimitivePaneRenderer {
  private source?: SeriesAttachedParameter;
  private labels: (Position & MarkerHit)[] = [];
  labelAt(point: Position): MarkerHit | undefined {
    // 后绘制的标签在上层，边缘处标签横坐标可能与原始成交点不同。
    return this.labels.findLast(
      label => Math.abs(label.x - point.x) <= RADIUS && Math.abs(label.y - point.y) <= RADIUS,
    );
  }
  private readonly views: IPrimitivePaneView[] = [{ zOrder: () => 'top', renderer: () => this }];
  markers: TradeMarker[] = [];

  attached(source: SeriesAttachedParameter) {
    this.source = source;
  }
  detached() {
    this.labels = [];
    this.source = undefined;
  }
  paneViews() {
    return this.views;
  }
  setMarkers(markers: TradeMarker[]) {
    if (!markers.length) this.labels = [];
    this.markers = markers;
    this.source?.requestUpdate();
  }

  // 左右价格轴共享顶部留白，避免价格与涨跌幅刻度错位。
  margins() {
    if (!this.source || !this.markers.length) return { above: 0, below: 0 };
    const chart = this.source.chart;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return { above: 0, below: 0 };
    const visible = this.markers.filter(marker => marker.index >= range.from && marker.index <= range.to);
    if (!visible.length) return { above: 0, below: 0 };
    const extra = visible.some(marker => marker.hasBuy && marker.hasSell) ? LABEL_SIZE : 0;
    const limit = chart.paneSize(0).height * MAX_MARGIN_SHARE;
    return { above: Math.min(limit, LIFT + extra), below: 0 };
  }
  autoscaleInfo() {
    return { priceRange: null, margins: this.margins() };
  }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
    const source = this.source;
    if (!source || !this.markers.length) return;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save();
      context.font = 'bold 11px Inter, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.lineWidth = 1;
      this.labels = this.markers.flatMap<Position & MarkerHit>(marker => {
        const x = source.chart.timeScale().logicalToCoordinate(marker.index);
        if (x == null || x < 0 || x > mediaSize.width) return [];
        const y = source.series.priceToCoordinate(marker.price);
        if (y == null) return [];
        const point = { x, y };
        const label = labelPosition(source, marker, point, mediaSize.width);
        return drawTrade(context, marker, point, label);
      });
      context.restore();
    });
  }
}
