import type { LinePoints, SubSpec } from '@/renderer/features/chart/types';
import { HistogramSeries, LineSeries, LineStyle } from 'lightweight-charts';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';

const COMPACT_MAIN_WEIGHT = 2.2;
const EXPANDED_MAIN_WEIGHT = 2.6;
export class IndicatorManager {
  constructor(private readonly chart: IChartApi) {}
  private readonly overlays = new Map<string, ISeriesApi<'Line'>>();
  private subSeries: ISeriesApi<'Histogram' | 'Line'>[] = [];
  private subSignature = '';

  clearOverlays() {
    for (const series of this.overlays.values()) this.chart.removeSeries(series);
    this.overlays.clear();
  }
  setOverlays(lines: LinePoints[]) {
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

  private createPane(spec: SubSpec, paneIndex: number) {
    const histograms = spec.histograms.map(hist => {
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

      return series;
    });
    const lines = spec.lines.map(line => {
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
      return series;
    });
    const [anchor] = [...histograms, ...lines];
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

    return [...histograms, ...lines];
  }
  setSubs(specs: SubSpec[], small: boolean) {
    const signature = specs.map(spec => [spec.kind, ...spec.lines.map(line => line.id)].join(':')).join(',');
    if (signature !== this.subSignature) {
      this.subSignature = signature;
      // 先收集后删除，避免遍历中修改数组导致残留。
      for (const series of [...this.subSeries]) this.chart.removeSeries(series);

      this.subSeries = specs.flatMap((spec, index) => this.createPane(spec, index + 1));
      const [main, ...panes] = this.chart.panes();
      main?.setStretchFactor(small ? COMPACT_MAIN_WEIGHT : EXPANDED_MAIN_WEIGHT);
      for (const pane of panes) pane.setStretchFactor(1);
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
}
