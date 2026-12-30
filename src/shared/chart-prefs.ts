import type { Adjustment, ChartPeriod } from './kline';
import { defaultAdjustment, isAdjustment, isChartPeriod } from './kline';

// 图表偏好：SQLite 按版本保存，损坏项逐项回退默认值。运行时图表实例与令牌禁止写入。
export type SubIndicatorType = 'vol' | 'macd' | 'kdj' | 'rsi' | 'obv';
export interface SubIndicator {
  type: SubIndicatorType;
}
export interface ChartPrefs {
  version: 1;
  period: ChartPeriod;
  adjustment: Adjustment;
  redUp: boolean;
  hollowCandles: boolean;
  grid: boolean;
  crosshair: boolean;
  costLine: boolean;
  historicalCost: boolean;
  tradeMarkers: boolean;
  priceLine: boolean;
  prevCloseLine: boolean;
  highLowMarks: boolean;
  formingBar: boolean;
  mainIndicator: 'ma' | 'ema' | 'boll' | 'off';
  maPeriods: number[];
  subs: SubIndicator[];
  params: {
    macd: [number, number, number];
    kdj: [number, number, number];
    rsi: number;
    boll: [number, number];
    volMa: boolean;
  };
}

export const defaultChartPrefs: ChartPrefs = {
  version: 1,
  period: 'intraday',
  adjustment: 'forward',
  redUp: true,
  hollowCandles: false,
  grid: true,
  crosshair: true,
  costLine: true,
  historicalCost: false,
  tradeMarkers: true,
  priceLine: true,
  prevCloseLine: true,
  highLowMarks: true,
  formingBar: true,
  mainIndicator: 'ma',
  maPeriods: [5, 10, 20],
  subs: [{ type: 'vol' }],
  params: { macd: [12, 26, 9], kdj: [9, 3, 3], rsi: 14, boll: [20, 2], volMa: true },
};

const MA_CHOICES = [5, 10, 20, 30, 60, 120, 250];
const SUB_TYPES: SubIndicatorType[] = ['vol', 'macd', 'kdj', 'rsi', 'obv'];
const RSI_CHOICES = [6, 12, 14, 24];
const MAX_SUBS = 3;

const num = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, parsed));
};

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

// 逐项校验并回退：旧版本或损坏配置不影响其余字段。
export function normalizeChartPrefs(raw: unknown): ChartPrefs {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const params = (typeof source.params === 'object' && source.params !== null ? source.params : {}) as Record<
    string,
    unknown
  >;
  const macd = Array.isArray(params.macd) ? params.macd : [];
  const kdj = Array.isArray(params.kdj) ? params.kdj : [];
  const boll = Array.isArray(params.boll) ? params.boll : [];
  const maPeriods = Array.isArray(source.maPeriods)
    ? [
        ...new Set(
          source.maPeriods.filter(
            (value): value is number => typeof value === 'number' && MA_CHOICES.includes(value),
          ),
        ),
      ].sort((a, b) => a - b)
    : defaultChartPrefs.maPeriods;
  const subs = Array.isArray(source.subs)
    ? source.subs
        .map(item =>
          typeof item === 'object' && item !== null ? (item as Record<string, unknown>).type : null,
        )
        .filter(
          (type): type is SubIndicatorType =>
            typeof type === 'string' && SUB_TYPES.includes(type as SubIndicatorType),
        )
        .slice(0, MAX_SUBS)
        .map(type => ({ type }))
    : defaultChartPrefs.subs;
  const period = isChartPeriod(source.period) ? source.period : defaultChartPrefs.period;
  return {
    version: 1,
    period,
    adjustment: isAdjustment(source.adjustment) ? source.adjustment : defaultAdjustment(period),
    redUp: bool(source.redUp, defaultChartPrefs.redUp),
    hollowCandles: bool(source.hollowCandles, defaultChartPrefs.hollowCandles),
    grid: bool(source.grid, defaultChartPrefs.grid),
    crosshair: bool(source.crosshair, defaultChartPrefs.crosshair),
    costLine: bool(source.costLine, defaultChartPrefs.costLine),
    historicalCost: bool(source.historicalCost, defaultChartPrefs.historicalCost),
    tradeMarkers: bool(source.tradeMarkers, defaultChartPrefs.tradeMarkers),
    priceLine: bool(source.priceLine, defaultChartPrefs.priceLine),
    prevCloseLine: bool(source.prevCloseLine, defaultChartPrefs.prevCloseLine),
    highLowMarks: bool(source.highLowMarks, defaultChartPrefs.highLowMarks),
    formingBar: bool(source.formingBar, defaultChartPrefs.formingBar),
    mainIndicator:
      source.mainIndicator === 'ema' || source.mainIndicator === 'boll' || source.mainIndicator === 'off'
        ? source.mainIndicator
        : 'ma',
    maPeriods: maPeriods.length ? maPeriods : defaultChartPrefs.maPeriods,
    subs: subs.length || (Array.isArray(source.subs) && !source.subs.length) ? subs : defaultChartPrefs.subs,
    params: {
      macd: [num(macd[0], 12, 2, 60), num(macd[1], 26, 2, 120), num(macd[2], 9, 2, 60)],
      kdj: [num(kdj[0], 9, 2, 60), num(kdj[1], 3, 1, 30), num(kdj[2], 3, 1, 30)],
      rsi: RSI_CHOICES.includes(num(params.rsi, 14, 2, 60)) ? num(params.rsi, 14, 2, 60) : 14,
      boll: [num(boll[0], 20, 5, 120), num(boll[1], 2, 1, 6)],
      volMa: bool(params.volMa, defaultChartPrefs.params.volMa),
    },
  };
}
