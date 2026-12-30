import type {
  Logical,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
} from 'lightweight-charts';
import { holdingPrice } from '@/renderer/format';
import { palette } from './theme';
import type { HistoricalCost } from '@/shared/positions';

const DASH_PATTERN = [5, 4];
// 独立绘制，不向价格轴提供缩放范围，也不改变股票报价自身的精度。
export class CostLine implements ISeriesPrimitive, IPrimitivePaneRenderer {
  private source?: SeriesAttachedParameter;
  private price: number | null = null;
  private history?: HistoricalCost[];
  private readonly panes: IPrimitivePaneView[] = [{ renderer: () => this, zOrder: () => 'bottom' }];
  private readonly labels: ISeriesPrimitiveAxisView[] = [
    {
      coordinate: () => this.coordinate() ?? -1,
      visible: () => this.coordinate() != null,
      text: () => holdingPrice(this.price),
      textColor: () => palette.bg,
      backColor: () => palette.cost,
      tickVisible: () => false,
    },
  ];
  attached(source: SeriesAttachedParameter) {
    this.source = source;
  }
  detached() {
    this.source = undefined;
  }
  paneViews() {
    return this.panes;
  }
  priceAxisViews() {
    return this.price == null ? [] : this.labels;
  }
  setPrice(price: number | null, history?: HistoricalCost[]) {
    if (price === this.price && history === this.history) return;
    this.history = history;
    this.price = price;
    this.source?.requestUpdate();
  }
  private coordinate() {
    if (this.price == null || !this.source) return null;
    const y = this.source.series.priceToCoordinate(this.price);
    return y != null && y >= 0 && y < this.source.chart.paneSize(0).height ? y : null;
  }
  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
    if (this.history && this.source) {
      const source = this.source;
      const history = this.history;
      target.useMediaCoordinateSpace(({ context }) => drawHistory(context, source, history));
      return;
    }
    const y = this.coordinate();
    if (y == null) return;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const center = Math.floor(y) + 0.5;
      context.save();
      context.strokeStyle = palette.cost;
      context.lineWidth = 1;
      context.setLineDash(DASH_PATTERN);
      context.beginPath();
      context.moveTo(0, center);
      context.lineTo(mediaSize.width, center);
      context.stroke();
      context.restore();
    });
  }
}

function drawHistory(
  context: CanvasRenderingContext2D,
  source: SeriesAttachedParameter,
  history: HistoricalCost[],
) {
  const scale = source.chart.timeScale();
  const range = scale.getVisibleLogicalRange();
  if (!range) return;
  const first = Math.max(0, Math.floor(range.from) - 1);
  const last = Math.min(history.length - 1, Math.ceil(range.to) + 1);
  context.save();
  context.strokeStyle = palette.cost;
  context.lineWidth = 1.5;
  context.beginPath();
  for (let index = first; index <= last; index++) {
    const { value, cycle } = history[index];
    if (value == null) continue;
    const y = source.series.priceToCoordinate(value);
    const x = scale.logicalToCoordinate(index as Logical);
    const right = scale.logicalToCoordinate((index + 1) as Logical);
    if (x == null || y == null || right == null) continue;
    const next = history[index + 1];
    const connected = next?.cycle === cycle && next.value != null;
    context.moveTo(x, y);
    context.lineTo(connected ? right : (x + right) / 2, y);
    if (connected) {
      const nextY = source.series.priceToCoordinate(next.value!);
      if (nextY != null) context.lineTo(right, nextY);
    }
  }
  context.stroke();
  context.restore();
}
