import type { LinePoints, SubSpec, PriceLineSpec, ControllerHooks } from '@/renderer/features/chart/types';
import { createChart } from 'lightweight-charts';
import type { IChartApi, LogicalRange } from 'lightweight-charts';

import type { ChartPrefs } from '@/shared/chart-prefs';
import { chartOptions } from './theme';
import { IndicatorManager } from './IndicatorManager';
import { DrawingManager } from './DrawingManager';

import { SeriesManager } from './SeriesManager';
// lightweight-charts 封装：主图蜡烛/分时 + 多窗格副图 + 水平线 + 十字光标图例。
export class ChartController {
  readonly chart: IChartApi;
  private disposed = false;
  private small: boolean;

  private readonly indicators: IndicatorManager;
  private readonly drawings: DrawingManager;
  readonly series: SeriesManager;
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

    this.indicators = new IndicatorManager(this.chart);
    this.series = new SeriesManager(this.chart, prefs, digits, this.indicators);
    this.chart.subscribeCrosshairMove(params =>
      this.hooks.onLegend(
        this.disposed || (!this.prefs.crosshair && !this.prefs.tradeMarkers) || !params.point ? null : params,
      ),
    );
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((range: LogicalRange | null) => {
      if (this.disposed) return;
      const lastIndex = this.series.lastIndex;
      this.series.syncMarkers();
      this.hooks.onRange(range, lastIndex);
    });

    this.drawings = new DrawingManager(
      container,
      this.chart,
      () => this.series.main,
      hooks,
      digits,
      () => this.resetScale(),
      () => this.goRealtime(),
    );
  }
  setOverlays(lines: LinePoints[]) {
    if (!this.disposed && this.series.main) this.indicators.setOverlays(lines);
  }
  setSubs(specs: SubSpec[]) {
    if (!this.disposed) this.indicators.setSubs(specs, this.small);
  }
  setHLines(lines: PriceLineSpec[]) {
    if (!this.disposed) this.drawings.setHLines(lines);
  }
  goRealtime() {
    this.chart.timeScale().scrollToRealTime();
  }

  resetScale() {
    this.series.main?.priceScale().applyOptions({ autoScale: true });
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
    this.series.applyPrefs(prefs);
  }

  remove() {
    this.disposed = true;
    this.drawings.remove();
    this.chart.remove();
  }
}
