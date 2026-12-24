import type { PriceLineSpec, ControllerHooks } from '@/renderer/features/chart/types';
import { LineStyle } from 'lightweight-charts';
import type { IChartApi, IPriceLine, ISeriesApi } from 'lightweight-charts';
const HIT_PX = 6;
type PriceLineEntry = { line: IPriceLine; spec: PriceLineSpec };
type LineStore = Map<string, PriceLineEntry>;

type MainSeries = ISeriesApi<'Candlestick'> | ISeriesApi<'Area'>;
export class DrawingManager {
  private readonly hLines = new Map<string, { line: IPriceLine; spec: PriceLineSpec }>();
  private drag: { id: string; kind: 'hline'; reverted: number } | null = null;
  private disposed = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly chart: IChartApi,
    private readonly getMain: () => MainSeries | undefined,
    private readonly hooks: ControllerHooks,
    private readonly digits: number,
    private readonly resetScale: () => void,
    private readonly goRealtime: () => void,
  ) {
    container.addEventListener('contextmenu', this.handleContext);
    container.addEventListener('dblclick', this.handleDoubleClick);
    container.addEventListener('pointermove', this.handlePointerMove);
    container.addEventListener('pointerdown', this.handlePointerDown);
    container.addEventListener('pointerup', this.handlePointerUp);
    container.addEventListener('pointerleave', this.handlePointerLeave);
  }

  remove() {
    this.disposed = true;
    this.container.removeEventListener('contextmenu', this.handleContext);
    this.container.removeEventListener('dblclick', this.handleDoubleClick);
    this.container.removeEventListener('pointermove', this.handlePointerMove);
    this.container.removeEventListener('pointerdown', this.handlePointerDown);
    this.container.removeEventListener('pointerup', this.handlePointerUp);
    this.container.removeEventListener('pointerleave', this.handlePointerLeave);
  }
  setHLines(specs: PriceLineSpec[]) {
    this.syncLines(this.hLines, specs);
  }

  private syncLines(store: LineStore, specs: PriceLineSpec[]) {
    const main = this.getMain();
    if (!main) return;
    const seen = new Set<string>();
    for (const spec of specs) {
      seen.add(spec.id);
      const existing = store.get(spec.id);
      if (existing) {
        existing.line.applyOptions({
          price: spec.price,
          color: spec.color,
          title: spec.label,
          lineStyle: spec.dashed ? LineStyle.Dashed : LineStyle.Solid,
          axisLabelVisible: spec.axisLabel,
        });
        existing.spec = spec;
      } else {
        const line = main.createPriceLine({
          price: spec.price,
          color: spec.color,
          lineWidth: 1,
          lineStyle: spec.dashed ? LineStyle.Dashed : LineStyle.Solid,
          axisLabelVisible: spec.axisLabel,
          title: spec.label,
        });
        store.set(spec.id, { line, spec });
      }
    }
    for (const [id, entry] of [...store]) {
      if (!seen.has(id)) {
        main.removePriceLine(entry.line);
        store.delete(id);
      }
    }
  }

  private revertLine(id: string) {
    const entry = this.hLines.get(id);
    if (entry) entry.line.applyOptions({ price: entry.spec.price });
  }

  priceToY(price: number): number | null {
    return this.getMain()?.priceToCoordinate(price) ?? null;
  }

  priceAt(y: number): number | null {
    const price = this.getMain()?.coordinateToPrice(y);
    return price == null || !Number.isFinite(price) ? null : Number(price.toFixed(this.digits));
  }

  private lineHit(y: number) {
    for (const [id, entry] of this.hLines) {
      const cy = this.priceToY(entry.spec.price);
      if (cy != null && Math.abs(cy - y) <= HIT_PX) return { id, kind: 'hline' as const };
    }
    return null;
  }

  private mainPaneHeight(): number {
    return this.chart.panes()[0]?.getHeight() ?? this.container.clientHeight;
  }

  private handleContext = (event: MouseEvent) => {
    if (this.disposed) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = this.container.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const inMainPane = y <= this.mainPaneHeight() + 2;
    const hit = inMainPane ? this.lineHit(y) : null;
    const price = inMainPane ? this.priceAt(y) : null;
    this.hooks.onContext({
      x: event.clientX,
      y: event.clientY,
      price: hit ? (this.hLines.get(hit.id)?.spec.price ?? price) : price,
      lineId: hit?.id ?? null,
      lineKind: hit?.kind ?? null,
    });
  };

  private handleDoubleClick = (event: MouseEvent) => {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    // 双击价格轴恢复自动缩放并跟随最新；双击主图区域交给工作区（进入/退出大图）。
    const x = event.clientX - rect.left;
    if (
      x < this.chart.priceScale('left').width() ||
      x > rect.width - this.chart.priceScale('right').width()
    ) {
      this.resetScale();
      this.goRealtime();
      return;
    }
    this.hooks.onPlotDoubleClick();
  };

  private handlePointerMove = (event: PointerEvent) => {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const y = event.clientY - rect.top;
    if (this.drag) {
      const price = this.priceAt(y);
      if (price != null) {
        this.hLines.get(this.drag.id)?.line.applyOptions({ price });
        this.hooks.onHLineDrag(this.drag.id, price);
      }
      return;
    }
    this.container.style.cursor = this.lineHit(y) ? 'ns-resize' : '';
  };

  private handlePointerDown = (event: PointerEvent) => {
    if (this.disposed || event.button !== 0) return;
    const rect = this.container.getBoundingClientRect();
    const hit = this.lineHit(event.clientY - rect.top);
    const spec = hit ? this.hLines.get(hit.id)?.spec : undefined;
    if (!hit || !spec) return;
    this.drag = { id: hit.id, kind: hit.kind, reverted: spec.price };
    void this.container.setPointerCapture(event.pointerId);
    // 拖线期间临时禁止平移与缩放，避免图表跟着移动。
    this.chart.applyOptions({ handleScroll: false, handleScale: false });
  };

  private handlePointerUp = () => {
    const drag = this.drag;
    if (!drag) return;
    const price = this.hLines.get(drag.id)?.line.options().price ?? drag.reverted;
    this.chart.applyOptions({ handleScroll: true, handleScale: true });
    this.drag = null;
    this.container.style.cursor = '';
    this.hooks.onHLineDrag(drag.id, price);
  };

  private handlePointerLeave = () => {
    this.endDrag(true);
  };

  private endDrag(cancel: boolean) {
    const drag = this.drag;
    if (!drag) return;
    this.chart.applyOptions({ handleScroll: true, handleScale: true });
    this.drag = null;
    this.container.style.cursor = '';
    if (cancel) {
      this.revertLine(drag.id);
      this.hooks.onHLineDrag(drag.id, drag.reverted);
    }
  }
}
