import type { LinePoints, SubKind, SubSpec } from '@/renderer/features/chart/types';
import {
  bollingerBands,
  exponentialMovingAverage,
  kdj,
  macd,
  movingAverage,
  onBalanceVolume,
  rsi,
} from '@/shared/indicators';
import type { CandleBar, ChartPeriod } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { chartTimeSeconds } from '@/shared/kline';
import type { Time, UTCTimestamp } from 'lightweight-charts';
import { maColor, toChartTime } from '@/renderer/features/chart/core/theme';

export function toTimeOf(period: ChartPeriod, bar: CandleBar): Time {
  return toChartTime(period, bar.time, bar.tradingDate);
}

export function sameTime(a: Time, b: Time) {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function zipLine(
  period: ChartPeriod,
  bars: CandleBar[],
  values: Array<number | null>,
): LinePoints['data'] {
  return bars.flatMap((bar, index) => {
    const value = values[index];
    return value == null ? [] : [{ time: toTimeOf(period, bar), value }];
  });
}
export function zipHist(
  period: ChartPeriod,
  bars: CandleBar[],
  values: Array<number | null>,
  colorOf: (index: number) => string,
) {
  return bars.flatMap((bar, index) => {
    const value = values[index];
    return value == null ? [] : [{ time: toTimeOf(period, bar), value, color: colorOf(index) }];
  });
}
export const upDownColor = (prefs: ChartPrefs, bullish: boolean) =>
  bullish ? (prefs.redUp ? '#FF6B73' : '#46C98B') : prefs.redUp ? '#46C98B' : '#FF6B73';

export function mainOverlayLines(prefs: ChartPrefs, bars: CandleBar[], period: ChartPeriod): LinePoints[] {
  if (prefs.mainIndicator === 'off' || period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);

  const createLine = (label: string, values: Array<number | null>, color: string) => ({
    id: label,
    label,
    color,
    data: zipLine(period, bars, values),
  });
  if (prefs.mainIndicator === 'boll') {
    const bands = bollingerBands(closes, prefs.params.boll[0], prefs.params.boll[1]);

    return [
      createLine('BOLL', bands.mid, maColor(0)),
      createLine('BOLL上', bands.upper, maColor(1)),
      createLine('BOLL下', bands.lower, maColor(2)),
    ];
  }
  const series = prefs.mainIndicator === 'ema' ? exponentialMovingAverage : movingAverage;
  const prefix = prefs.mainIndicator === 'ema' ? 'EMA' : 'MA';

  return prefs.maPeriods.map((length, index) =>
    createLine(prefix + length, series(closes, length), maColor(index)),
  );
}
const VOLUME_PERIODS = [5, 10] as const;
interface IndicatorInput {
  prefs: ChartPrefs;
  bars: CandleBar[];
  period: ChartPeriod;
  closes: number[];
}
function buildVolume({ prefs, bars, period }: IndicatorInput): SubSpec {
  const data = zipHist(
    period,
    bars,
    bars.map(bar => bar.volume),
    index => upDownColor(prefs, bars[index].close >= bars[index].open),
  );

  const lines = prefs.params.volMa
    ? VOLUME_PERIODS.map((periodLength, index) => {
        const values = movingAverage(
          bars.map(bar => bar.volume ?? 0),
          periodLength,
        ).map((value, barIndex) => {
          const windowStart = Math.max(0, barIndex + 1 - periodLength);
          return bars.slice(windowStart, barIndex + 1).some(bar => bar.volume == null) ? null : value;
        });
        return {
          id: 'vma' + periodLength,
          label: 'VMA' + periodLength,
          color: maColor(index + 4),
          data: zipLine(period, bars, values),
        };
      })
    : [];
  return { kind: 'vol', histograms: [{ id: 'vol', color: '#69D7AD', data }], lines, guides: [] };
}

function buildMacd({ prefs, bars, period, closes }: IndicatorInput): SubSpec {
  const [fast, slow, signal] = prefs.params.macd;
  const result = macd(closes, fast, slow, signal);
  return {
    kind: 'macd',
    histograms: [
      {
        id: 'hist',
        color: '#69D7AD',
        data: zipHist(period, bars, result.hist, index => upDownColor(prefs, (result.hist[index] ?? 0) >= 0)),
      },
    ],
    lines: [
      { id: 'dif', label: 'DIF', color: '#F6C26B', data: zipLine(period, bars, result.dif) },
      { id: 'dea', label: 'DEA', color: '#8DBBFF', data: zipLine(period, bars, result.dea) },
    ],
    guides: [{ price: 0, color: '#4A5568', label: '0' }],
  };
}

function buildKdj({ prefs, bars, period }: IndicatorInput): SubSpec {
  const input = bars.map(bar => ({ high: bar.high, low: bar.low, close: bar.close }));
  const result = kdj(input, prefs.params.kdj[0]);
  return {
    kind: 'kdj',
    histograms: [],
    lines: [
      { id: 'k', label: 'K', color: '#F6C26B', data: zipLine(period, bars, result.k) },
      { id: 'd', label: 'D', color: '#8DBBFF', data: zipLine(period, bars, result.d) },
      { id: 'j', label: 'J', color: '#C792EA', data: zipLine(period, bars, result.j) },
    ],
    guides: [
      { price: 20, color: '#4A5568', label: '20' },
      { price: 80, color: '#4A5568', label: '80' },
    ],
  };
}

function buildRsi({ prefs, bars, period, closes }: IndicatorInput): SubSpec {
  return {
    kind: 'rsi',
    histograms: [],
    lines: [
      {
        id: 'rsi',
        label: 'RSI' + prefs.params.rsi,
        color: '#62D6AA',
        data: zipLine(period, bars, rsi(closes, prefs.params.rsi)),
      },
    ],
    guides: [
      { price: 30, color: '#4A5568', label: '30' },
      { price: 70, color: '#4A5568', label: '70' },
    ],
  };
}

function buildObv({ bars, period }: IndicatorInput): SubSpec {
  const input = bars.map(bar => ({
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume ?? undefined,
  }));
  return {
    kind: 'obv',
    histograms: [],
    lines: [
      { id: 'obv', label: 'OBV', color: '#7FD3F2', data: zipLine(period, bars, onBalanceVolume(input)) },
    ],
    guides: [],
  };
}
const indicatorBuilders = { vol: buildVolume, macd: buildMacd, kdj: buildKdj, rsi: buildRsi, obv: buildObv };
export function subSpecs(
  prefs: ChartPrefs,
  bars: CandleBar[],
  period: ChartPeriod,
  kinds: SubKind[],
  maxCount: number,
): SubSpec[] {
  if (period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);

  return kinds.slice(0, maxCount).map(kind => indicatorBuilders[kind]({ prefs, bars, period, closes }));
}
export const pointTime = (t: number) => Math.floor(chartTimeSeconds(t) / 1000) as UTCTimestamp;
