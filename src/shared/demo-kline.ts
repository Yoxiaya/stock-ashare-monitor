import { chinaClock } from './domain';
import type { Adjustment, CandleBar, ChartPeriod } from './kline';
import { isMinutePeriod, periodStart, validateBar } from './kline';

// 模拟模式专用：固定种子生成可重复的合法 OHLC 序列，绝不请求富途。
// 同一股票同一日期生成结果一致；日线终点衔接模拟报价的昨收。
function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function shiftDate(date: string, days: number): string {
  const shifted = new Date(Date.parse(date + 'T00:00:00+08:00') + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(shifted);
}

function isWeekday(date: string): boolean {
  return !chinaClock(Date.parse(date + 'T12:00:00+08:00')).weekend;
}

function previousTradingDays(today: string, count: number): string[] {
  const days: string[] = [];
  let cursor = shiftDate(today, -1);
  while (days.length < count) {
    if (isWeekday(cursor)) days.unshift(cursor);
    cursor = shiftDate(cursor, -1);
  }
  return days;
}

// 原始随机日线，再整体缩放使最后一根收盘价等于目标昨收，保证与模拟报价衔接。
function rawDaily(
  seed: number,
  days: string[],
): Array<Omit<CandleBar, 'time' | 'tradingDate' | 'completed' | 'prevClose' | 'turnoverRate'>> {
  const random = mulberry32(seed);
  const bars = [];
  let price = 40 + random() * 60;
  for (let i = 0; i < days.length; i++) {
    const open = price;
    const drift = (random() - 0.5) * 0.06;
    const close = Math.max(1, open * (1 + drift));
    const high = Math.max(open, close) * (1 + random() * 0.018);
    const low = Math.min(open, close) * (1 - random() * 0.018);
    const volume = Math.round((4_000_000 + random() * 8_000_000) * (1 + Math.abs(drift) * 12));
    const turnover = Math.round((volume * (open + close)) / 2);
    bars.push({
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume,
      turnover,
      prevClose: null,
    });
    price = close;
  }
  return bars;
}

const dailyCache = new Map<string, CandleBar[]>();

// 以 targetClose 作为最近一根已收盘日线的收盘价，生成截至今日的日线历史。
export function demoDaily(symbol: string, today: string, targetClose: number, count: number): CandleBar[] {
  const key = symbol + '|' + today + '|' + String(targetClose);
  const cached = dailyCache.get(key);
  if (cached) return cached.slice(-Math.max(count, 0));
  const days = previousTradingDays(today, 300);
  const raw = rawDaily(hashSeed(symbol), days);
  const scale = targetClose / raw[raw.length - 1].close;
  const bars: CandleBar[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index];
    // 原始值只在最后统一缩放一次；previousClose 这里必须用未缩放的原始价，避免双重乘 scale。
    const previousCloseRaw = index > 0 ? raw[index - 1].close : item.open * (1 - 0.004);
    bars.push(
      validateBar({
        time: Date.parse(days[index] + 'T00:00:00+08:00'),
        tradingDate: days[index],
        open: round2(item.open * scale),
        high: round2(item.high * scale),
        low: Math.max(0.01, round2(item.low * scale)),
        close: round2(item.close * scale),
        volume: item.volume,
        turnover: Math.round((item.turnover ?? 0) * scale),
        prevClose: round2(previousCloseRaw * scale),
        turnoverRate: null,
        completed: true,
      })!,
    );
  }
  dailyCache.set(key, bars);
  if (dailyCache.size > 40) dailyCache.delete(dailyCache.keys().next().value!);
  return bars.slice(-Math.max(count, 0));
}

// 分钟底层序列：最近 sessions 个交易日，日内随机游走并锚定该日开收，量能开盘/收盘放大的 U 形。
const minuteCache = new Map<string, CandleBar[]>();

function minuteSlotMinutes(): number[] {
  const slots: number[] = [];
  for (let minute = 570; minute < 690; minute++) slots.push(minute);
  for (let minute = 780; minute < 900; minute++) slots.push(minute);
  return slots;
}

export function demoMinutes(
  symbol: string,
  today: string,
  sessions: number,
  daily: CandleBar[],
): CandleBar[] {
  const key = symbol + '|' + today + '|' + sessions;
  const cached = minuteCache.get(key);
  if (cached) return cached;
  const slots = minuteSlotMinutes();
  const days = daily.slice(-sessions).map(bar => bar.tradingDate);
  const random = mulberry32(hashSeed(symbol + '#min#' + today));
  const bars: CandleBar[] = [];
  for (let index = 0; index < days.length; index++) {
    const dayBar = daily[daily.length - days.length + index];
    const previousClose =
      index > 0 ? daily[daily.length - days.length + index - 1].close : (dayBar.prevClose ?? dayBar.open);
    const open =
      index === 0
        ? Math.min(dayBar.high, Math.max(dayBar.low, previousClose * (1 + (random() - 0.5) * 0.01)))
        : Math.min(dayBar.high, Math.max(dayBar.low, previousClose));
    // 日内确定性路径：从开盘到收盘的带噪声插值，截断在当日高低内。
    for (let slot = 0; slot < slots.length; slot++) {
      const progress = (slot + 1) / slots.length;
      const anchor = open + (dayBar.close - open) * progress;
      const wiggle = Math.sin(slot / 13 + random() * 0.4) * dayBar.close * 0.0035;
      const close = Math.min(dayBar.high, Math.max(dayBar.low, round2(anchor + wiggle)));
      const openPrice = slot === 0 ? round2(open) : bars[bars.length - 1].close;
      const uShape = 1 + 2.2 * Math.pow(2 * progress - 1, 2);
      const volume = Math.max(
        1,
        Math.round(((dayBar.volume ?? 0) / slots.length) * uShape * (0.6 + random() * 0.8)),
      );
      const date = days[index];
      const minute = slots[slot];
      bars.push(
        validateBar({
          time: Date.parse(`${date}T00:00:00+08:00`) + minute * 60_000,
          tradingDate: date,
          open: openPrice,
          high: Math.max(openPrice, close),
          low: Math.min(openPrice, close),
          close,
          volume,
          turnover: Math.round(volume * close),
          prevClose: previousClose,
          turnoverRate: null,
          completed: true,
        })!,
      );
    }
  }
  minuteCache.set(key, bars);
  if (minuteCache.size > 40) minuteCache.delete(minuteCache.keys().next().value!);
  return bars;
}

function aggregate(source: CandleBar[], size: number, slots: number[]): CandleBar[] {
  const out: CandleBar[] = [];
  let current: CandleBar | null = null;
  let currentIndex = 0;
  for (const bar of source) {
    const date = bar.tradingDate;
    const minuteOfDay = Math.round((bar.time - Date.parse(date + 'T00:00:00+08:00')) / 60_000);
    if (currentIndex >= slots.length || slots[currentIndex] !== minuteOfDay) {
      currentIndex = slots.indexOf(minuteOfDay);
    }
    const bucketStart = slots[Math.floor(Math.max(currentIndex, 0) / size) * size];
    const time = Date.parse(date + 'T00:00:00+08:00') + bucketStart * 60_000;
    if (!current || current.time !== time) {
      if (current) out.push(current);
      current = {
        time,
        tradingDate: date,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        turnover: bar.turnover,
        prevClose: bar.prevClose,
        turnoverRate: bar.turnoverRate,
        completed: true,
      };
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume = (current.volume ?? 0) + (bar.volume ?? 0);
      current.turnover = (current.turnover ?? 0) + (bar.turnover ?? 0);
    }
  }
  if (current) out.push(current);
  return out;
}

function aggregateDaily(source: CandleBar[], keyOf: (date: string) => string): CandleBar[] {
  const out: CandleBar[] = [];
  for (const bar of source) {
    const key = keyOf(bar.tradingDate);
    const last = out[out.length - 1];
    if (!last || keyOf(last.tradingDate) !== key) {
      out.push({
        ...bar,
        time: Date.parse(key + 'T00:00:00+08:00'),
        tradingDate: key,
        prevClose: last?.close ?? bar.prevClose,
        turnoverRate: null,
        completed: true,
      });
    } else {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      last.volume = (last.volume ?? 0) + (bar.volume ?? 0);
      last.turnover = (last.turnover ?? 0) + (bar.turnover ?? 0);
    }
  }
  return out;
}

const weekKey = (date: string) => {
  const clock = chinaClock(Date.parse(date + 'T12:00:00+08:00'));
  const [year, month, day] = clock.date.split('-').map(Number);
  const shift = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return shiftDate(clock.date, -shift);
};

// 模拟历史分页：与真实接口相同的查询语义（before 严格早于该时刻）。
export function demoKlinePage(
  symbol: string,
  period: ChartPeriod,
  adjustment: Adjustment,
  today: string,
  todayClosed: boolean,
  prevClose: number,
  count: number,
  before?: number,
): { bars: CandleBar[]; hasMore: boolean } {
  const safeCount = Math.min(Math.max(count, 20), 3000);
  if (isMinutePeriod(period) || period === 'intraday') {
    const minutes = demoMinutes(symbol, today, 70, demoDaily(symbol, today, prevClose, 300));
    const bars =
      period === '1m'
        ? minutes
        : aggregate(
            minutes,
            { '5m': 5, '15m': 15, '30m': 30, '60m': 60 }[period as '5m'] ?? 5,
            minuteSlotMinutes(),
          );
    const filtered = before ? bars.filter(bar => bar.time < before) : bars;
    return { bars: filtered.slice(-safeCount), hasMore: filtered.length > safeCount };
  }
  const daily = demoDaily(symbol, today, prevClose, 320);
  const bars =
    period === '1d'
      ? daily
      : aggregateDaily(daily, period === '1w' ? weekKey : date => date.slice(0, 7) + '-01');
  const visible = todayClosed ? bars : bars.filter(bar => bar.tradingDate !== today);
  const filtered = before ? visible.filter(bar => bar.time < before) : visible;
  return { bars: filtered.slice(-safeCount), hasMore: filtered.length > safeCount };
}

// 模拟分时：当日全部已走过的分钟点 + 昨收。sessionNow 为上海当前分钟数（用于截断未来）。
export function demoIntraday(
  symbol: string,
  today: string,
  prevClose: number,
  sessionNow: number,
): { points: Array<{ t: number; p: number }>; prevClose: number } {
  const slots = minuteSlotMinutes();
  const dayMinutes = demoMinutes(symbol, today, 1, demoDaily(symbol, today, prevClose, 300)).filter(
    bar => bar.tradingDate === today,
  );
  const points = dayMinutes
    .filter(
      bar => slots[Math.round((bar.time - Date.parse(today + 'T00:00:00+08:00')) / 60_000)] <= sessionNow,
    )
    .map(bar => ({ t: bar.time, p: bar.close }));
  return { points, prevClose };
}

// 周期起点聚合后仍需保证 periodStart 一致（周/月线由渲染层按 BusinessDay 显示）。
export function demoPeriodStartConsistency(period: ChartPeriod, t: number): number {
  return periodStart(period, t);
}
