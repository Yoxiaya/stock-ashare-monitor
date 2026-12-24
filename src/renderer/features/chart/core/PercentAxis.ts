import type { LinePoints } from '@/renderer/features/chart/types';
import { LineSeries } from 'lightweight-charts';
import type { AutoScaleMargins, IChartApi, ISeriesApi } from 'lightweight-charts';
import { percent } from '@/renderer/format';
import { chartChange } from '@/shared/kline';
export class PercentAxis {
  constructor(
    private readonly chart: IChartApi,
    private readonly digits: number,
    private readonly tradeMargins: () => AutoScaleMargins,
  ) {}
  hasBase(price: number | null) {
    return this.percentBase === price;
  }
  private percentAxis?: ISeriesApi<'Line'>;
  private percentBase: number | null = null;
  // 两轴共用主图价格范围，右轴只换算标签。图表库自带百分比模式会随可视区起点改变基准。
  sync(base: number | null, data: LinePoints['data'], incremental = false) {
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
            return range
              ? { margins: this.tradeMargins(), priceRange: { minValue: range.from, maxValue: range.to } }
              : null;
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
}
