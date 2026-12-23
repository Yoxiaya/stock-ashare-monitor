import { chinaClock } from './domain';

// K 线图表共享类型与纯计算：周期映射、上海交易时段边界、K 线合并与校验。
export type ChartPeriod = 'intraday' | '1m' | '5m' | '15m' | '30m' | '60m' | '1d' | '1w' | '1M';
export type Adjustment = 'none' | 'forward' | 'backward';

export interface CandleBar {
  // 周期起点（上海本地）Unix 毫秒；分时为分钟时刻。
  time: number;
  tradingDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  turnover: number | null;
  prevClose: number | null;
  // 历史 K 线换手率为小数比例（0.008 = 0.8%），与快照百分数量纲不同。
  turnoverRate: number | null;
  completed: boolean;
}

export interface ChartQuery {
  symbol: string;
  period: ChartPeriod;
  adjustment: Adjustment;
  count: number;
  // 加载更早分页：取严格早于该时刻（周期起点毫秒）的数据。
  before?: number;
  // 手动刷新：绕过缓存新鲜度与拒权暂停（仍受服务端限频约束）。
  refresh?: boolean;
}

export interface KlinePage {
  query: ChartQuery;
  bars: CandleBar[];
  hasMore: boolean;
  asOf: number;
  // 直接可展示的口径/状态说明，例如「前复权」「模拟行情」。
  note: string;
  status: 'ready' | 'loading' | 'empty' | 'denied' | 'error';
}

const ADJUSTMENT_AUTYPE: Record<Adjustment, number> = { none: 0, forward: 1, backward: 2 };
const PERIOD_KTYPE: Record<Exclude<ChartPeriod, 'intraday'>, number> = {
  '1m': 1,
  '5m': 6,
  '15m': 7,
  '30m': 8,
  '60m': 9,
  '1d': 2,
  '1w': 3,
  '1M': 4,
};
const PERIOD_COUNT: Record<ChartPeriod, number> = {
  intraday: 1,
  '1m': 300,
  '5m': 250,
  '15m': 250,
  '30m': 250,
  '60m': 250,
  '1d': 250,
  '1w': 200,
  '1M': 120,
};
const MINUTE_PERIODS = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '60m': 60 } as const;
const ALL_FORMING_PERIODS: ChartPeriod[] = ['1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'];

export const chartPeriods: ChartPeriod[] = ['intraday', '1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'];
export const periodLabel: Record<ChartPeriod, string> = {
  intraday: '分时',
  '1m': '1分',
  '5m': '5分',
  '15m': '15分',
  '30m': '30分',
  '60m': '60分',
  '1d': '日K',
  '1w': '周K',
  '1M': '月K',
};

export const isChartPeriod = (value: unknown): value is ChartPeriod =>
  chartPeriods.includes(value as ChartPeriod);
export const isAdjustment = (value: unknown): value is Adjustment =>
  value === 'none' || value === 'forward' || value === 'backward';

export function historyKtype(period: ChartPeriod): number | null {
  return period === 'intraday' ? null : PERIOD_KTYPE[period];
}

export function autypeOf(adjustment: Adjustment): number {
  return ADJUSTMENT_AUTYPE[adjustment];
}

export function defaultAdjustment(period: ChartPeriod): Adjustment {
  // 分钟默认不复权，日/周/月默认前复权，分时无复权概念。
  return period === 'intraday' || isMinutePeriod(period) ? 'none' : 'forward';
}

export function defaultCount(period: ChartPeriod): number {
  return PERIOD_COUNT[period];
}

export function isMinutePeriod(period: ChartPeriod): boolean {
  return period in MINUTE_PERIODS;
}

export const shanghaiOffset = '+08:00';

// 解析富途返回的时间：'YYYYMMDD'、'YYYY-MM-DD' 或 'YYYY-MM-DD HH:MM:SS'，均按上海时区。
export function parseShanghaiTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    if (value >= 10000101 && value <= 99991231) return parseShanghaiTime(String(value));
    return value >= 100_000_000_000 && value < 10_000_000_000_000 ? value : null;
  }
  if (typeof value !== 'string' || !value) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (compact) return Date.parse(`${compact[1]}-${compact[2]}-${compact[3]}T00:00:00${shanghaiOffset}`);
  const date = /^(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (date) return Date.parse(`${date[1]}T00:00:00${shanghaiOffset}`);
  const full = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(value);
  if (full) return Date.parse(`${full[1]}T${full[2]}${shanghaiOffset}`);
  return null;
}

// 图表横轴时间：分钟周期把上海墙钟时间编码为伪 UTC（秒），日/周/月由渲染层用 BusinessDay。
export function chartTimeMs(t: number): number {
  const clock = chinaClock(t);
  return Date.parse(`${clock.date}T00:00:00Z`) + clock.minute * 60_000;
}

// 分时需要秒级精度（Asia/Shanghai 无夏令时，秒位与时区无关），否则同一分钟内的多个点会塌缩成竖线。
export function chartTimeSeconds(t: number): number {
  return chartTimeMs(t) + (Math.floor(t / 1000) % 60) * 1000;
}

export function businessDay(tradingDate: string): { year: number; month: number; day: number } {
  const [year, month, day] = tradingDate.split('-').map(Number);
  return { year, month, day };
}

const SESSION_AM_START = 570; // 09:30
const SESSION_AM_END = 690; // 11:30
const SESSION_PM_START = 780; // 13:00
const SESSION_PM_END = 900; // 15:00
const dateAtMinute = (date: string, minute: number) =>
  Date.parse(`${date}T00:00:00${shanghaiOffset}`) + minute * 60_000;

// A 股 60 分 K 按交易时段切块：09:30–10:30、10:30–11:30、13:00–14:00、14:00–15:00，不按整点取整。
// 集合竞价归入当日上午首根；午休归入上午最后一根；收盘后归入下午最后一根。
export function periodStart(period: ChartPeriod, t: number): number {
  if (period === 'intraday') return t;
  const clock = chinaClock(t);
  const minute = clock.minute;
  if (period === '1w') {
    const [year, month, day] = clock.date.split('-').map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const shift = (weekday + 6) % 7; // 周一为起点
    const startUtc = Date.UTC(year, month - 1, day - shift);
    const iso = new Date(startUtc).toISOString().slice(0, 10);
    return Date.parse(`${iso}T00:00:00${shanghaiOffset}`);
  }
  if (period === '1M') {
    return Date.parse(`${clock.date.slice(0, 7)}-01T00:00:00${shanghaiOffset}`);
  }
  if (period === '1d') return dateAtMinute(clock.date, 0);
  const size = MINUTE_PERIODS[period as keyof typeof MINUTE_PERIODS];
  const lastSlot = (base: number, end: number) => base + Math.floor((end - base - 1) / size) * size;
  const base = minute >= SESSION_PM_START ? SESSION_PM_START : SESSION_AM_START;
  let slotMinute: number;
  if (minute < SESSION_AM_START) slotMinute = SESSION_AM_START;
  else if (minute < SESSION_AM_END) slotMinute = base + Math.floor((minute - base) / size) * size;
  else if (minute < SESSION_PM_START) slotMinute = lastSlot(SESSION_AM_START, SESSION_AM_END);
  else if (minute < SESSION_PM_END) slotMinute = base + Math.floor((minute - base) / size) * size;
  else slotMinute = lastSlot(SESSION_PM_START, SESSION_PM_END);
  return dateAtMinute(clock.date, slotMinute);
}

// 形成中 K 线的成交量来自周期起点后的累计增量，跨日、重连漏报时置空等待校准。
export interface FormingQuote {
  at: number;
  price: number;
  volume: number | null;
}

export class FormingTracker {
  private day = '';
  private lastCum: number | null = null;
  private readonly volumeByStart = new Map<string, number>();
  // 周期累计基准被破坏（成交量回落/漏报）后的周期键：量显示缺失，等待官方校准。
  private readonly brokenKeys = new Set<string>();
  private readonly bars = new Map<ChartPeriod, CandleBar>();
  // 各周期当前起点的首笔价格：程序收到的第一笔不当真实开盘，仅作待校准的占位开盘。
  private readonly firsts = new Map<ChartPeriod, { start: number; price: number }>();

  reset() {
    this.day = '';
    this.lastCum = null;
    this.volumeByStart.clear();
    this.bars.clear();
    this.firsts.clear();
  }

  apply(quote: FormingQuote): void {
    const clock = chinaClock(quote.at);
    if (clock.date !== this.day) {
      this.day = clock.date;
      this.lastCum = null;
      this.volumeByStart.clear();
      this.brokenKeys.clear();
      this.bars.clear();
      this.firsts.clear();
    }
    // 成交量回落或漏报：当日累计基准被破坏，相关周期量显示缺失，等待官方校准。
    if (this.lastCum != null && (quote.volume == null || quote.volume < this.lastCum)) {
      for (const period of ALL_FORMING_PERIODS) {
        this.brokenKeys.add(period + '|' + periodStart(period, quote.at));
      }
    }
    for (const period of ALL_FORMING_PERIODS) {
      const start = periodStart(period, quote.at);
      const known = this.firsts.get(period);
      if (!known || known.start !== start) this.firsts.set(period, { start, price: quote.price });
    }
    let delta: number | null = null;
    if (quote.volume != null && this.lastCum != null && quote.volume >= this.lastCum) {
      delta = quote.volume - this.lastCum;
    }
    this.lastCum = quote.volume != null && quote.volume >= 0 ? quote.volume : null;
    if (delta == null) return;
    for (const size of Object.values(MINUTE_PERIODS)) {
      this.accumulate(periodBySize(size), quote, delta);
    }
    this.accumulate('1d', quote, delta);
    this.accumulate('1w', quote, delta);
    this.accumulate('1M', quote, delta);
  }

  private accumulate(period: ChartPeriod, quote: FormingQuote, delta: number) {
    const start = periodStart(period, quote.at);
    // 多个周期可能共享同一时间起点（如 5m/15m/30m/60m 都从 09:30 起），键必须带上周期避免串量。
    const key = period + '|' + start;
    this.volumeByStart.set(key, (this.volumeByStart.get(key) ?? 0) + delta);
  }

  // 返回该周期当前形成中的 K 线；跨入新周期时旧 K 线标记为已完成（由官方数据校准）。
  forming(period: ChartPeriod): CandleBar | null {
    const bar = this.bars.get(period);
    return bar && !bar.completed ? { ...bar } : null;
  }

  update(period: ChartPeriod, quote: FormingQuote): CandleBar | null {
    if (quote.price <= 0 || !Number.isFinite(quote.price)) return this.forming(period);
    const clock = chinaClock(quote.at);
    if (clock.date !== this.day) {
      // apply 尚未处理跨日（测试直接调用 update 时）的兜底。
      this.day = clock.date;
      this.lastCum = null;
      this.volumeByStart.clear();
      this.brokenKeys.clear();
      this.bars.clear();
      this.firsts.clear();
    }
    const start = periodStart(period, quote.at);
    const existing = this.bars.get(period);
    if (existing && existing.time !== start) existing.completed = true;
    const first = this.firsts.get(period);
    const openPrice = first && first.start === start ? first.price : quote.price;
    const current: CandleBar =
      existing && existing.time === start
        ? existing
        : {
            time: start,
            tradingDate: clock.date,
            open: openPrice,
            high: openPrice,
            low: openPrice,
            close: quote.price,
            volume: null,
            turnover: null,
            prevClose: null,
            turnoverRate: null,
            completed: false,
          };
    current.high = Math.max(current.high, quote.price);
    current.low = Math.min(current.low, quote.price);
    current.close = quote.price;
    const volumeKey = period + '|' + start;
    current.volume = this.brokenKeys.has(volumeKey) ? null : (this.volumeByStart.get(volumeKey) ?? null);
    this.bars.set(period, current);
    return { ...current };
  }

  // 官方 K 线到达后校准：与官方同周期的形成中 K 线丢弃，以官方为准。
  calibrate(period: ChartPeriod, official: CandleBar | null) {
    if (!official) return;
    const existing = this.bars.get(period);
    if (existing && existing.time === official.time) this.bars.delete(period);
  }

  // 用官方当前价校准形成中 K 线的 OHLC：不触碰成交量累计基准（量等待官方分页校准）。
  calibratePrice(period: ChartPeriod, quote: FormingQuote): CandleBar | null {
    if (quote.price <= 0 || !Number.isFinite(quote.price)) return this.forming(period);
    const clock = chinaClock(quote.at);
    if (clock.date !== this.day) {
      this.day = clock.date;
      this.lastCum = null;
      this.volumeByStart.clear();
      this.brokenKeys.clear();
      this.bars.clear();
      this.firsts.clear();
    }
    const start = periodStart(period, quote.at);
    const existing = this.bars.get(period);
    if (existing && existing.time !== start) existing.completed = true;
    const first = this.firsts.get(period);
    const openPrice = first && first.start === start ? first.price : quote.price;
    const current: CandleBar =
      existing && existing.time === start
        ? existing
        : {
            time: start,
            tradingDate: clock.date,
            open: openPrice,
            high: openPrice,
            low: openPrice,
            close: quote.price,
            volume: null,
            turnover: null,
            prevClose: null,
            turnoverRate: null,
            completed: false,
          };
    current.high = Math.max(current.high, quote.price);
    current.low = Math.min(current.low, quote.price);
    current.close = quote.price;
    this.bars.set(period, current);
    return { ...current };
  }
}

function periodBySize(size: number): ChartPeriod {
  return (Object.keys(MINUTE_PERIODS) as Array<keyof typeof MINUTE_PERIODS>).find(
    key => MINUTE_PERIODS[key] === size,
  ) as ChartPeriod;
}

export function chartChange(price: number, base: number | null | undefined) {
  if (base == null || !Number.isFinite(base) || base <= 0 || !Number.isFinite(price)) return null;
  const delta = price - base;
  return { delta, pct: Math.round((delta / base) * 1e8) / 1e6 };
}

export function displayBars(history: CandleBar[], forming: CandleBar | null): CandleBar[] {
  const last = history.at(-1);
  if (!forming || !last || forming.time < last.time) return history;
  if (forming.time > last.time) return [...history, forming];
  // 历史接口可能已经返回当前周期。保留开盘及已知极值，避免重复时间点。
  return [
    ...history.slice(0, -1),
    {
      ...last,
      completed: false,
      close: forming.close,
      high: Math.max(last.high, forming.high),
      low: Math.min(last.low, forming.low),
      volume: forming.volume ?? last.volume,
    },
  ];
}

// 按周期起点合并两段 K 线，按时间升序返回。
export function mergeBars(base: CandleBar[], incoming: CandleBar[]): CandleBar[] {
  const byTime = new Map<number, CandleBar>();
  const put = (bar: CandleBar) => {
    const existing = byTime.get(bar.time);
    if (!existing) {
      byTime.set(bar.time, { ...bar });
      return;
    }
    byTime.set(bar.time, {
      ...existing,
      open: bar.open,
      high: Math.max(existing.high, bar.high),
      low: Math.min(existing.low, bar.low),
      close: bar.close,
      volume: bar.volume ?? existing.volume,
      turnover: bar.turnover ?? existing.turnover,
      prevClose: bar.prevClose ?? existing.prevClose,
      completed: existing.completed || bar.completed,
    });
  };
  for (const bar of base) put(bar);
  for (const bar of incoming) put(bar);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

// 校验 K 线记录：有限数值与 OHLC 关系，非法记录直接丢弃（不以零填补）。
export function validateBar(bar: CandleBar): CandleBar | null {
  const { open, high, low, close } = bar;
  const finite = (value: number) => Number.isFinite(value) && value > 0;
  if (!finite(open) || !finite(high) || !finite(low) || !finite(close)) return null;
  if (high < low || high < open || high < close || low > open || low > close) return null;
  if (bar.volume != null && (!Number.isFinite(bar.volume) || bar.volume < 0)) return { ...bar, volume: null };
  if (bar.turnover != null && (!Number.isFinite(bar.turnover) || bar.turnover < 0))
    return { ...bar, turnover: null };
  return { ...bar };
}
