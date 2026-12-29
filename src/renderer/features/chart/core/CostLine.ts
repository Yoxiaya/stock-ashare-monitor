import type {
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
} from 'lightweight-charts';
import { holdingPrice } from '@/renderer/format';
import { palette } from './theme';

const DASH_PATTERN = [5, 4];
// 独立绘制，不向价格轴提供缩放范围，也不改变股票报价自身的精度。
export class CostLine implements ISeriesPrimitive, IPrimitivePaneRenderer {
  private source?: SeriesAttachedParameter;
  private price: number | null = null;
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
  setPrice(price: number | null) {
    if (price === this.price) return;
    this.price = price;
    this.source?.requestUpdate();
  }
  private coordinate() {
    if (this.price == null || !this.source) return null;
    const y = this.source.series.priceToCoordinate(this.price);
    return y != null && y >= 0 && y < this.source.chart.paneSize(0).height ? y : null;
  }
  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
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
