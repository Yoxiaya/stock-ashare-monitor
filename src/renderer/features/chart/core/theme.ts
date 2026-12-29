import { ColorType, CrosshairMode, LineStyle } from 'lightweight-charts';
import type { DeepPartial, ChartOptions, BusinessDay, UTCTimestamp } from 'lightweight-charts';
import { businessDay, chartTimeMs } from '@/shared/kline';
import type { ChartPeriod } from '@/shared/kline';
import type { ChartPrefs } from '@/shared/chart-prefs';

// 图表配色与外观：与全局 #282C34 主题一致，红涨绿跌可由偏好切换。
export const palette = {
  buy: '#FF818B',
  sell: '#50D6A0',
  bg: '#282C34',
  panel: '#30353F',
  grid: '#353B46',
  paneDivider: '#748BA8',
  text: '#E7EDF5',
  muted: '#A9B2C1',
  accent: '#9BC5F7',
  up: '#FF6B73',
  down: '#46C98B',
  flat: '#8A94A6',
  alert: '#F5B942',
  cost: '#C4A7FF',
  hline: '#8A94A6',
  lineColors: ['#F6C26B', '#8DBBFF', '#C792EA', '#62D6AA', '#FF9E80', '#7FD3F2', '#E6A8FF'],
};

export const maColor = (index: number) => palette.lineColors[index % palette.lineColors.length];

export function latestPriceColor(price: number, reference: number | null, redUp: boolean) {
  if (reference == null || reference <= 0 || price === reference) return palette.accent;
  return price > reference === redUp ? palette.up : palette.down;
}

function crosshairStyle(prefs: ChartPrefs) {
  return {
    visible: prefs.crosshair,
    labelVisible: prefs.crosshair,
    color: '#6B7689',
    width: 1,
    style: LineStyle.Dashed,
    labelBackgroundColor: '#303640',
  } as const;
}
export function chartOptions(prefs: ChartPrefs, small: boolean): DeepPartial<ChartOptions> {
  const isIntraday = prefs.period === 'intraday';
  const rightOffset = small ? 0.5 : 2;
  return {
    layout: {
      attributionLogo: false,
      background: { type: ColorType.Solid, color: palette.bg },
      textColor: palette.muted,
      fontSize: small ? 9 : 10,
      fontFamily: small ? 'Arial, MiSans, sans-serif' : getComputedStyle(document.documentElement).fontFamily,
      panes: {
        separatorColor: palette.paneDivider,
        separatorHoverColor: palette.accent,
        enableResize: true,
      },
    },
    grid: {
      vertLines: { color: palette.grid, visible: prefs.grid },
      horzLines: { color: palette.grid, visible: prefs.grid },
    },
    leftPriceScale: { visible: true, borderColor: palette.grid, entireTextOnly: true },
    rightPriceScale: { visible: true, borderColor: palette.grid, entireTextOnly: true },
    timeScale: {
      visible: true,
      borderColor: palette.grid,
      timeVisible: !isDailyPlus(prefs.period),
      secondsVisible: false,
      // 双边固定时图表库随画布宽度和分时点数计算缩小下限，放大仍沿用原行为。
      lockVisibleTimeRangeOnResize: isIntraday,
      fixLeftEdge: isIntraday,
      fixRightEdge: isIntraday,
      rightOffset: isIntraday ? 0 : rightOffset,
      barSpacing: small ? 4 : 6,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: crosshairStyle(prefs),
      horzLine: crosshairStyle(prefs),
    },
    localization: { locale: 'zh-CN' },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: {
      mouseWheel: true,
      pinch: true,
      axisPressedMouseMove: { time: true, price: false },
      axisDoubleClickReset: false,
    },
    autoSize: true,
  };
}

export const candleOptions = (prefs: ChartPrefs, precision = 2) => {
  const up = prefs.redUp ? palette.up : palette.down;
  const down = prefs.redUp ? palette.down : palette.up;
  const hollow = prefs.hollowCandles;
  return {
    priceScaleId: 'left',
    upColor: hollow ? 'rgba(0,0,0,0)' : up,
    downColor: down,
    borderUpColor: up,
    borderDownColor: down,
    wickUpColor: up,
    wickDownColor: down,
    borderVisible: true,
    priceLineVisible: false,
    lastValueVisible: false,
    priceFormat: { type: 'price' as const, precision, minMove: 10 ** -precision },
  };
};

// 时间映射：分钟周期用上海墙钟编码的伪 UTC 秒；日/周/月用 BusinessDay，禁止重复加 8 小时。
export function toChartTime(
  period: ChartPeriod,
  time: number,
  tradingDate: string,
): UTCTimestamp | BusinessDay {
  if (period === '1d' || period === '1w' || period === '1M') return businessDay(tradingDate);
  return Math.floor(chartTimeMs(time) / 1000) as UTCTimestamp;
}

export const isDailyPlus = (period: ChartPeriod) => period === '1d' || period === '1w' || period === '1M';
