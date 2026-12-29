import { AreaSeries, CandlestickSeries, LineStyle, createSeriesMarkers } from 'lightweight-charts';
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { CandleBar, ChartPeriod } from '@/shared/kline';
import { chinaClock } from '@/shared/domain';
import { chartTimeSeconds } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { candleOptions, latestPriceColor, palette, toChartTime } from './theme';

import { IndicatorManager } from './IndicatorManager';

import { PercentAxis } from './PercentAxis';
import type { TradeMarker } from '@/renderer/features/chart/types';
import { CostLine } from './CostLine';
import { TradeMarkerLayer } from './TradeMarkerLayer';
import { visibleExtremes } from '@/renderer/features/chart/utils/markers';

export class SeriesManager {
  private period: ChartPeriod = '1d';
  private candles?: ISeriesApi<'Candlestick'>;
  private area?: ISeriesApi<'Area'>;
  readonly costLine = new CostLine();
  readonly tradeLayer = new TradeMarkerLayer();
  private markers?: ISeriesMarkersPluginApi<Time>;
  private lastPriceLine?: IPriceLine;
  private prevCloseLine?: IPriceLine;
  private lastPrice = 0;
  private intradayDay = '';
  private intradayCount = 0;
  private bars: CandleBar[] = [];

  private readonly axis: PercentAxis;
  constructor(
    private readonly chart: IChartApi,
    private prefs: ChartPrefs,
    private readonly digits: number,
    private readonly indicators: IndicatorManager,
  ) {
    this.axis = new PercentAxis(chart, digits, () => this.tradeLayer.margins());
  }
  tradingDateAt(x: number) {
    if (this.period !== '1d') return undefined;
    const scale = this.chart.timeScale();
    const offset = x - this.chart.priceScale('left').width();
    if (offset < 0 || offset >= scale.width()) return undefined;
    const index = scale.coordinateToLogical(offset);
    return index == null ? undefined : this.bars[Math.round(index)]?.tradingDate;
  }

  get lastIndex() {
    return (this.period === 'intraday' ? this.intradayCount : this.bars.length) - 1;
  }
  applyPrefs(prefs: ChartPrefs) {
    this.prefs = prefs;
    this.candles?.applyOptions(candleOptions(prefs, this.digits));
  }
  get main(): ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | undefined {
    return this.candles ?? this.area;
  }

  private rebuildMain(kind: 'candles' | 'area') {
    this.main?.detachPrimitive(this.costLine);
    this.main?.detachPrimitive(this.tradeLayer);
    if (this.candles) {
      this.chart.removeSeries(this.candles);
      this.candles = undefined;
    }
    if (this.area) {
      this.chart.removeSeries(this.area);
      this.area = undefined;
    }
    this.indicators.clearOverlays();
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
    this.main!.attachPrimitive(this.costLine);
    this.main!.attachPrimitive(this.tradeLayer);
    // 主图系列重建后，价格线与副图一并重建（由后续 render*/setSubs 调用恢复）。
    this.lastPriceLine = undefined;
    this.prevCloseLine = undefined;
  }

  private shouldFitIntraday(day: string, count: number) {
    if (!count) return false;
    if (day !== this.intradayDay || this.intradayCount < 2) return true;
    if (count === this.intradayCount) return false;
    // 在替换数据前判断原视口是否覆盖全天，避免行情刷新打断手动放大。
    const range = this.chart.timeScale().getVisibleLogicalRange();
    return !range || (range.from <= 0 && range.to >= this.intradayCount - 1);
  }

  renderIntraday(points: Array<{ t: number; p: number }>, prevClose: number | null, prefs: ChartPrefs) {
    this.period = 'intraday';
    if (!this.area) this.rebuildMain('area');
    // 分时保留秒级时间精度（每两秒一个报价点），截断到分钟会让同分钟的点塌缩成竖线。
    const data = points.map(point => ({
      time: Math.floor(chartTimeSeconds(point.t) / 1000) as UTCTimestamp,
      value: point.p,
    }));
    const day = points.length ? chinaClock(points[0].t).date : '';
    const shouldFit = this.shouldFitIntraday(day, points.length);
    this.intradayDay = day;
    this.intradayCount = points.length;
    this.area!.setData(data);
    this.axis.sync(prevClose, data);
    this.bars = [];
    this.lastPrice = points.length ? points[points.length - 1].p : 0;
    this.syncReferenceLines(prevClose, prefs.priceLine);
    if (shouldFit) this.chart.timeScale().fitContent();
  }

  renderCandles(period: ChartPeriod, bars: CandleBar[], prevClose: number | null, prefs: ChartPrefs) {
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
    const axisBars = incremental && this.axis.hasBase(prevClose) ? [last] : bars;
    this.axis.sync(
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

  setQuotePrice(price: number, prevClose: number | null) {
    if (!Number.isFinite(price) || price <= 0) return;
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
      const color = latestPriceColor(this.lastPrice, prevClose, this.prefs.redUp);
      if (!this.lastPriceLine) {
        this.lastPriceLine = main.createPriceLine({
          price: this.lastPrice,
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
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
        });
      } else {
        this.prevCloseLine.applyOptions({ price: prevClose });
      }
    } else if (this.prevCloseLine) {
      main.removePriceLine(this.prevCloseLine);
      this.prevCloseLine = undefined;
    }
  }

  setTradeMarkers(markers: TradeMarker[]) {
    this.tradeLayer.setMarkers(markers);
    this.syncMarkers();
  }

  syncMarkers() {
    if (!this.markers) return;
    if (!this.bars.length || !this.prefs.highLowMarks) {
      this.markers.setMarkers([]);
      return;
    }
    const range = this.chart.timeScale().getVisibleLogicalRange();

    this.markers.setMarkers(
      visibleExtremes(this.bars, this.tradeLayer.markers, range, this.period, this.digits),
    );
  }
}
