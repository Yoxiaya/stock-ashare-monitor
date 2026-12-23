import {
  AreaSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LogicalRange,
  MouseEventParams,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { CandleBar, ChartPeriod } from '../../../shared/kline';
import { percent } from '../../format';
import { chartChange, chartTimeSeconds } from '../../../shared/kline';
import type { ChartPrefs } from '../../../shared/chart-prefs';
import { candleOptions, chartOptions, palette, toChartTime } from './theme';

export type SubKind = 'vol' | 'macd' | 'kdj' | 'rsi' | 'obv';
export interface LinePoints {
  id: string;
  label: string;
  color: string;
  data: Array<{ time: Time; value: number }>;
}
export interface HistPoints {
  id: string;
  color: string;
  data: Array<{ time: Time; value: number; color?: string }>;
}
export interface SubSpec {
  kind: SubKind;
  histograms: HistPoints[];
  lines: LinePoints[];
  guides: Array<{ price: number; color: string; label: string }>;
}
export interface PriceLineSpec {
  id: string;
  price: number;
  color: string;
  label: string;
  dashed: boolean;
  axisLabel: boolean;
}

export interface ControllerHooks {
  onLegend(params: MouseEventParams<Time> | null): void;
  onRange(range: LogicalRange | null, lastIndex: number): void;
  onContext(info: {
    x: number;
    y: number;
    price: number | null;
    lineId: string | null;
    lineKind: 'hline' | null;
  }): void;
  onHLineDrag(id: string, price: number): void;
  onPlotDoubleClick(): void;
}

const HIT_PX = 6;
type PriceLineEntry = { line: IPriceLine; spec: PriceLineSpec };
type LineStore = Map<string, PriceLineEntry>;
// 注：本环境的 esbuild 二进制对「元组 + 内联字符串联合」泛型存在解析缺陷，统一用具名元组类型绕开。

// lightweight-charts 封装：主图蜡烛/分时 + 多窗格副图 + 水平线 + 十字光标图例。
export class ChartController {
  readonly chart: IChartApi;
  private period: ChartPeriod = '1d';
  private candles?: ISeriesApi<'Candlestick'>;
  private area?: ISeriesApi<'Area'>;
  private percentAxis?: ISeriesApi<'Line'>;
  private percentBase: number | null = null;
  private trades: SeriesMarker<Time>[] = [];
  private markers?: ISeriesMarkersPluginApi<Time>;
  private readonly overlays = new Map<string, ISeriesApi<'Line'>>();
  private subSeries: ISeriesApi<'Histogram' | 'Line'>[] = [];
  private subSignature = '';
  private readonly hLines = new Map<string, { line: IPriceLine; spec: PriceLineSpec }>();
  private lastPriceLine?: IPriceLine;
  private prevCloseLine?: IPriceLine;
  private lastPrice = 0;
  private bars: CandleBar[] = [];
  private drag: { id: string; kind: 'hline'; reverted: number } | null = null;
  private disposed = false;
  private small: boolean;

  constructor(
    readonly container: HTMLElement,
    private prefs: ChartPrefs,
    small: boolean,
    private readonly hooks: ControllerHooks,
    private readonly digits = 2,
  ) {
    this.small = small;
    this.chart = createChart(container, {
      ...chartOptions(prefs, small),
      width: container.clientWidth,
      height: container.clientHeight,
    });
    this.chart.subscribeCrosshairMove(params =>
      this.hooks.onLegend(this.disposed || !this.prefs.crosshair || !params.point ? null : params),
    );
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((range: LogicalRange | null) => {
      if (this.disposed) return;
      const lastIndex = this.bars.length - 1;
      this.syncMarkers();
      this.hooks.onRange(range, lastIndex);
    });
    container.addEventListener('contextmenu', this.handleContext);
    container.addEventListener('dblclick', this.handleDoubleClick);
    container.addEventListener('pointermove', this.handlePointerMove);
    container.addEventListener('pointerdown', this.handlePointerDown);
    container.addEventListener('pointerup', this.handlePointerUp);
    container.addEventListener('pointerleave', this.handlePointerLeave);
  }

  private get main(): ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | undefined {
    return this.candles ?? this.area;
  }

  private rebuildMain(kind: 'candles' | 'area') {
    if (this.candles) {
      this.chart.removeSeries(this.candles);
      this.candles = undefined;
    }
    if (this.area) {
      this.chart.removeSeries(this.area);
      this.area = undefined;
    }
    for (const series of this.overlays.values()) this.chart.removeSeries(series);
    this.overlays.clear();
    this.markers = undefined;
    if (kind === 'candles') {
      this.candles = this.chart.addSeries(CandlestickSeries, candleOptions(this.prefs, this.digits), 0);
    } else {
      this.area = this.chart.addSeries(
        AreaSeries,
        {
          priceScaleId: 'left',
          lineColor: palette.accent,
          topColor: '#8DBBFF3B',
          bottomColor: '#8DBBFF03',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: { type: 'price', precision: this.digits, minMove: 10 ** -this.digits },
        },
        0,
      );
    }
    this.markers = createSeriesMarkers(this.main!, [], { autoScale: false });
    // 主图系列重建后，价格线与副图一并重建（由后续 render*/setSubs 调用恢复）。
    this.lastPriceLine = undefined;
    this.prevCloseLine = undefined;
  }

  // 两轴共用主图价格范围，右轴只换算标签。图表库自带百分比模式会随可视区起点改变基准。
  private syncPercentAxis(base: number | null, data: LinePoints['data'], incremental = false) {
    if (base == null || !Number.isFinite(base) || base <= 0 || !data.length) {
      if (this.percentAxis) this.chart.removeSeries(this.percentAxis);
      this.percentAxis = undefined;
      this.percentBase = null;
      return;
    }
    const priceFormat = {
      type: 'custom' as const,
      minMove: 10 ** -this.digits,
      formatter: (price: number) => percent(chartChange(price, base)?.pct ?? null),
      tickmarksFormatter: (prices: number[]) => {
        const values = prices.map(price => chartChange(price, base)?.pct ?? null);
        const labels = values.map(percent);
        if (new Set(labels).size === labels.length) return labels;
        return values.map(value => (value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(4) + '%'));
      },
    };
    if (!this.percentAxis) {
      this.percentAxis = this.chart.addSeries(
        LineSeries,
        {
          priceScaleId: 'right',
          lineVisible: false,
          crosshairMarkerVisible: false,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat,
          autoscaleInfoProvider: () => {
            const range = this.chart.priceScale('left').getVisibleRange();
            return range ? { priceRange: { minValue: range.from, maxValue: range.to } } : null;
          },
        },
        0,
      );
    } else if (base !== this.percentBase) {
      this.percentAxis.applyOptions({ priceFormat });
    }
    if (incremental && base === this.percentBase) this.percentAxis.update(data[data.length - 1]);
    else this.percentAxis.setData(data);
    this.percentBase = base;
  }

  renderIntraday(points: Array<{ t: number; p: number }>, prevClose: number | null, prefs: ChartPrefs) {
    if (this.disposed) return;
    this.period = 'intraday';
    if (!this.area) this.rebuildMain('area');
    // 分时保留秒级时间精度（每两秒一个报价点），截断到分钟会让同分钟的点塌缩成竖线。
    const data = points.map(point => ({
      time: Math.floor(chartTimeSeconds(point.t) / 1000) as UTCTimestamp,
      value: point.p,
    }));
    this.area!.setData(data);
    this.syncPercentAxis(prevClose, data);
    this.bars = [];
    this.lastPrice = points.length ? points[points.length - 1].p : 0;
    this.syncReferenceLines(prevClose, prefs.priceLine);
  }

  renderCandles(period: ChartPeriod, bars: CandleBar[], prevClose: number | null, prefs: ChartPrefs) {
    if (this.disposed) return;
    this.period = period;
    if (!this.candles) this.rebuildMain('candles');
    const last = bars.at(-1);
    const incremental =
      last &&
      !last.completed &&
      this.bars.length > 0 &&
      (bars.length === this.bars.length || bars.length === this.bars.length + 1) &&
      bars.at(-2) === this.bars[bars.length - 2] &&
      last.time >= this.bars.at(-1)!.time;
    this.bars = bars;
    if (incremental) this.candles!.update(this.mapCandle(last));
    else this.candles!.setData(bars.map(bar => this.mapCandle(bar)));
    const axisBars = incremental && this.percentBase === prevClose ? [last] : bars;
    this.syncPercentAxis(
      prevClose,
      axisBars.map(bar => ({
        time: toChartTime(period, bar.time, bar.tradingDate),
        value: bar.close,
      })),
      incremental,
    );
    this.lastPrice = last?.close ?? 0;
    this.syncReferenceLines(prevClose, prefs.priceLine);
    this.syncMarkers();
  }

  private mapCandle(bar: CandleBar): { time: Time; open: number; high: number; low: number; close: number } {
    return {
      time: toChartTime(this.period, bar.time, bar.tradingDate) as Time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    };
  }

  setOverlays(lines: LinePoints[]) {
    if (this.disposed || !this.main) return;
    const seen = new Set<string>();
    for (const line of lines) {
      seen.add(line.id);
      let series = this.overlays.get(line.id);
      if (!series) {
        series = this.chart.addSeries(
          LineSeries,
          {
            priceScaleId: 'left',
            color: line.color,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          0,
        );
        this.overlays.set(line.id, series);
      }
      series.setData(line.data.map(point => ({ time: point.time, value: point.value })));
      series.applyOptions({ color: line.color });
    }
    for (const [id, series] of [...this.overlays]) {
      if (!seen.has(id)) {
        this.chart.removeSeries(series);
        this.overlays.delete(id);
      }
    }
  }

  // 副图：指标组合变化时重建系列；组合不变时按创建顺序就地刷新数据（分页/校准后不重建）。
  setSubs(specs: SubSpec[]) {
    if (this.disposed) return;
    const signature = specs.map(spec => [spec.kind, ...spec.lines.map(line => line.id)].join(':')).join(',');
    if (signature !== this.subSignature) {
      this.subSignature = signature;
      // 先收集后删除，避免遍历中修改数组导致残留。
      for (const series of [...this.subSeries]) this.chart.removeSeries(series);
      this.subSeries = [];
      let paneIndex = 1;
      for (const spec of specs) {
        for (const hist of spec.histograms) {
          const series = this.chart.addSeries(
            HistogramSeries,
            {
              color: hist.color,
              priceLineVisible: false,
              lastValueVisible: false,
              priceFormat:
                spec.kind === 'vol'
                  ? { type: 'volume', precision: 0 }
                  : { type: 'price', precision: 2, minMove: 0.01 },
            },
            paneIndex,
          );
          series.setData(hist.data);
          this.subSeries.push(series);
        }
        for (const line of spec.lines) {
          const series = this.chart.addSeries(
            LineSeries,
            {
              color: line.color,
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            paneIndex,
          );
          series.setData(line.data);
          this.subSeries.push(series);
        }
        const anchor = this.subSeries[this.subSeries.length - spec.lines.length - spec.histograms.length];
        for (const guide of spec.guides) {
          anchor?.createPriceLine({
            price: guide.price,
            color: guide.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: guide.label,
          });
        }
        paneIndex++;
      }
      const panes = this.chart.panes();
      if (this.small) {
        panes[0]?.setStretchFactor(2.2);
        for (let index = 1; index < panes.length; index++) panes[index].setStretchFactor(1);
      } else {
        panes[0]?.setStretchFactor(2.6);
        for (let index = 1; index < panes.length; index++) panes[index].setStretchFactor(1);
      }
      return;
    }
    // 就地刷新：按创建顺序（histograms 在前、lines 在后）逐个 setData。
    let cursor = 0;
    for (const spec of specs) {
      for (const hist of spec.histograms) {
        const series = this.subSeries[cursor++] as ISeriesApi<'Histogram'> | undefined;
        series?.setData(hist.data);
      }
      for (const line of spec.lines) {
        const series = this.subSeries[cursor++] as ISeriesApi<'Line'> | undefined;
        series?.setData(line.data);
      }
    }
  }

  setQuotePrice(price: number, prevClose: number | null) {
    if (this.disposed || !Number.isFinite(price) || price <= 0) return;
    this.lastPrice = price;
    this.syncReferenceLines(prevClose, this.prefs.priceLine);
  }

  private syncReferenceLines(prevClose: number | null, showLastPrice: boolean) {
    const main = this.main;
    if (!main) return;
    if (this.lastPriceLine && (!showLastPrice || this.lastPrice <= 0)) {
      main.removePriceLine(this.lastPriceLine);
      this.lastPriceLine = undefined;
    } else if (showLastPrice && this.lastPrice > 0) {
      const reference = prevClose ?? 0;
      const rising = this.lastPrice > reference;
      const color =
        reference <= 0 || reference === this.lastPrice
          ? palette.accent
          : rising === this.prefs.redUp
            ? palette.up
            : palette.down;
      if (!this.lastPriceLine) {
        this.lastPriceLine = main.createPriceLine({
          price: this.lastPrice,
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: '最新',
        });
      } else {
        this.lastPriceLine.applyOptions({ price: this.lastPrice, color });
      }
    }
    if (this.prefs.prevCloseLine && prevClose != null && prevClose > 0) {
      if (!this.prevCloseLine) {
        this.prevCloseLine = main.createPriceLine({
          price: prevClose,
          color: palette.hline,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '昨收',
        });
      } else {
        this.prevCloseLine.applyOptions({ price: prevClose });
      }
    } else if (this.prevCloseLine) {
      main.removePriceLine(this.prevCloseLine);
      this.prevCloseLine = undefined;
    }
  }

  setHLines(specs: PriceLineSpec[]) {
    this.syncLines(this.hLines, specs);
  }

  private syncLines(store: LineStore, specs: PriceLineSpec[]) {
    const main = this.main;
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
    return this.main?.priceToCoordinate(price) ?? null;
  }

  priceAt(y: number): number | null {
    const price = this.main?.coordinateToPrice(y);
    return price == null || !Number.isFinite(price) ? null : Number(price.toFixed(this.digits));
  }

  setTradeMarkers(markers: SeriesMarker<Time>[]) {
    this.trades = markers;
    this.syncMarkers();
  }

  private syncMarkers() {
    if (!this.markers) return;
    if (!this.bars.length || !this.prefs.highLowMarks) {
      this.markers.setMarkers(this.trades);
      return;
    }
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range) return this.markers.setMarkers(this.trades);
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(this.bars.length - 1, Math.ceil(range.to));
    if (to <= from) return this.markers.setMarkers(this.trades);
    let high = this.bars[from];
    let low = this.bars[from];
    for (let index = from; index <= to; index++) {
      if (this.bars[index].high > high.high) high = this.bars[index];
      if (this.bars[index].low < low.low) low = this.bars[index];
    }
    const markers: SeriesMarker<Time>[] = [
      {
        time: this.mapCandle(high).time,
        position: 'aboveBar',
        color: palette.muted,
        shape: 'arrowDown',
        text: high.high.toFixed(this.digits),
      },
      {
        time: this.mapCandle(low).time,
        position: 'belowBar',
        color: palette.muted,
        shape: 'arrowUp',
        text: low.low.toFixed(this.digits),
      },
    ];
    const order = (time: Time) =>
      typeof time === 'number'
        ? time
        : typeof time === 'string'
          ? Date.parse(time)
          : Date.UTC(time.year, time.month - 1, time.day);
    const visible = markers.filter(
      m => !this.trades.some(t => order(t.time) === order(m.time) && t.position === m.position),
    );
    this.markers.setMarkers([...this.trades, ...visible].sort((a, b) => order(a.time) - order(b.time)));
  }

  goRealtime() {
    this.chart.timeScale().scrollToRealTime();
  }

  resetScale() {
    this.main?.priceScale().applyOptions({ autoScale: true });
    this.chart.timeScale().fitContent();
  }

  shiftVisible(direction: -1 | 1) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    this.chart.timeScale().setVisibleLogicalRange({ from: range.from + direction, to: range.to + direction });
  }

  applyPrefs(prefs: ChartPrefs, small: boolean) {
    this.prefs = prefs;
    this.small = small;
    this.chart.applyOptions(chartOptions(prefs, small));
    this.candles?.applyOptions(candleOptions(prefs, this.digits));
  }

  remove() {
    this.disposed = true;
    this.container.removeEventListener('contextmenu', this.handleContext);
    this.container.removeEventListener('dblclick', this.handleDoubleClick);
    this.container.removeEventListener('pointermove', this.handlePointerMove);
    this.container.removeEventListener('pointerdown', this.handlePointerDown);
    this.container.removeEventListener('pointerup', this.handlePointerUp);
    this.container.removeEventListener('pointerleave', this.handlePointerLeave);
    this.chart.remove();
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
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const inMainPane = y <= this.mainPaneHeight() + 2;
    const hit = inMainPane ? this.lineHit(y) : null;
    const price = inMainPane ? this.priceAt(y) : null;
    this.hooks.onContext({
      x,
      y,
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
