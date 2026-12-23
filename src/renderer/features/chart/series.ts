import {
  bollingerBands,
  exponentialMovingAverage,
  kdj,
  macd,
  movingAverage,
  onBalanceVolume,
  rsi,
} from '../../../shared/indicators';

import type { CandleBar, ChartPeriod } from '../../../shared/kline';
import type { ChartPrefs } from '../../../shared/chart-prefs';
import type { Time } from 'lightweight-charts';
import { maColor, toChartTime } from './theme';
import type { LinePoints, SubKind, SubSpec } from './controller';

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
  const data: LinePoints['data'] = [];
  for (let index = 0; index < bars.length; index++) {
    const value = values[index];
    if (value == null) continue;
    data.push({ time: toTimeOf(period, bars[index]), value });
  }
  return data;
}

export function zipHist(
  period: ChartPeriod,
  bars: CandleBar[],
  values: Array<number | null>,
  colorOf: (index: number) => string,
) {
  const data: Array<{ time: Time; value: number; color?: string }> = [];
  for (let index = 0; index < bars.length; index++) {
    const value = values[index];
    if (value == null) continue;
    data.push({ time: toTimeOf(period, bars[index]), value, color: colorOf(index) });
  }
  return data;
}

export const upDownColor = (prefs: ChartPrefs, bullish: boolean) =>
  bullish ? (prefs.redUp ? '#FF6B73' : '#46C98B') : prefs.redUp ? '#46C98B' : '#FF6B73';

export function mainOverlayLines(prefs: ChartPrefs, bars: CandleBar[], period: ChartPeriod): LinePoints[] {
  if (prefs.mainIndicator === 'off' || period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);
  const lines: LinePoints[] = [];
  const push = (label: string, values: Array<number | null>, color: string) =>
    lines.push({ id: label, label, color, data: zipLine(period, bars, values) });
  if (prefs.mainIndicator === 'boll') {
    const bands = bollingerBands(closes, prefs.params.boll[0], prefs.params.boll[1]);
    push('BOLL', bands.mid, maColor(0));
    push('BOLL上', bands.upper, maColor(1));
    push('BOLL下', bands.lower, maColor(2));
    return lines;
  }
  const series = prefs.mainIndicator === 'ema' ? exponentialMovingAverage : movingAverage;
  const prefix = prefs.mainIndicator === 'ema' ? 'EMA' : 'MA';
  prefs.maPeriods.forEach((n, index) => push(prefix + n, series(closes, n), maColor(index)));
  return lines;
}

export function subSpecs(
  prefs: ChartPrefs,
  bars: CandleBar[],
  period: ChartPeriod,
  kinds: SubKind[],
  maxCount: number,
): SubSpec[] {
  if (period === 'intraday') return [];
  const closes = bars.map(bar => bar.close);
  return kinds.slice(0, maxCount).map((kind): SubSpec => {
    if (kind === 'vol') {
      const data = zipHist(
        period,
        bars,
        bars.map(bar => bar.volume),
        index => upDownColor(prefs, bars[index].close >= bars[index].open),
      );
      const lines: LinePoints[] = [];
      if (prefs.params.volMa) {
        for (const n of [5, 10]) {
          const values = movingAverage(
            bars.map(bar => bar.volume ?? 0),
            n,
          ).map((value, i) =>
            bars.slice(Math.max(0, i + 1 - n), i + 1).some(bar => bar.volume == null) ? null : value,
          );
          lines.push({
            id: 'vma' + n,
            label: 'VMA' + n,
            color: maColor(n === 5 ? 4 : 5),
            data: zipLine(period, bars, values),
          });
        }
      }
      return { kind, histograms: [{ id: 'vol', color: '#69D7AD', data }], lines, guides: [] };
    }
    if (kind === 'macd') {
      const [fast, slow, signal] = prefs.params.macd;
      const result = macd(closes, fast, slow, signal);
      return {
        kind,
        histograms: [
          {
            id: 'hist',
            color: '#69D7AD',
            data: zipHist(period, bars, result.hist, index =>
              upDownColor(prefs, (result.hist[index] ?? 0) >= 0),
            ),
          },
        ],
        lines: [
          { id: 'dif', label: 'DIF', color: '#F6C26B', data: zipLine(period, bars, result.dif) },
          { id: 'dea', label: 'DEA', color: '#8DBBFF', data: zipLine(period, bars, result.dea) },
        ],
        guides: [{ price: 0, color: '#4A5568', label: '0' }],
      };
    }
    if (kind === 'kdj') {
      const input = bars.map(bar => ({ high: bar.high, low: bar.low, close: bar.close }));
      const result = kdj(input, prefs.params.kdj[0]);
      return {
        kind,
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
    if (kind === 'rsi') {
      return {
        kind,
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
  });
}
