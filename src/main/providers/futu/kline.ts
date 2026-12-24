import { chinaClock } from '@/shared/domain';
import { object } from './feed';
import { classifyRequestError, unwrapBody } from './detail';
import type { Adjustment, CandleBar, ChartPeriod, ChartQuery, KlinePage } from '@/shared/kline';
import {
  autypeOf,
  historyKtype,
  isMinutePeriod,
  mergeBars,
  parseShanghaiTime,
  periodStart,
  validateBar,
} from '@/shared/kline';

type Raw = Record<string, unknown>;

// 多周期 K 线服务：内存 LRU 缓存按 股票|周期|复权 隔离，游标与请求代次由服务保管。
export interface KlineHooks {
  request(path: string, params: Record<string, string>, codeList?: string[]): Promise<unknown>;
  now(): number;
  today(): string;
  todayClosed(): boolean;
  changed(background: boolean): void;
  // 官方当前价（cur-kline）到达：主进程据此校准形成中 K 线。
  onCurrentBar?(symbol: string, price: number, time: number): void;
}

interface CacheEntry {
  bars: CandleBar[];
  cursor: { page_token: string } | { next_time: string } | null;
  hasMore: boolean;
  fetchedAt: number;
  day: string;
  confirmedClose: boolean;
  lastBefore: number | null;
  seq: number;
  pending?: Promise<void>;
  blocked: boolean;
  attempts: number;
  nextAttemptAt: number;
  status: 'ready' | 'loading' | 'empty' | 'denied' | 'error';
  note: string;
}

const adjustmentLabel: Record<Adjustment, string> = { none: '不复权', forward: '前复权', backward: '后复权' };
const CACHE_GROUPS = 30;
const CACHE_BARS = 3000;
const minuteRefreshMs = 30_000;
const dailyRefreshMs = 60_000;
const backoffBaseMs = 5_000;
const backoffMaxMs = 10 * 60_000;
const rateLimitDefaultMs = 60_000;

const emptyEntry = (): CacheEntry => ({
  bars: [],
  cursor: null,
  hasMore: false,
  fetchedAt: 0,
  day: '',
  confirmedClose: false,
  lastBefore: null,
  seq: 0,
  blocked: false,
  attempts: 0,
  nextAttemptAt: 0,
  status: 'ready',
  note: '',
});

// 解析官方 kline_list：时间/数值/OHLC 校验，升序去重；日线及以上排除未收盘的当天。
export function parseKlineBars(
  data: unknown,
  period: ChartPeriod,
  today: string,
  todayClosed: boolean,
): CandleBar[] {
  const rawList = (data as Raw)?.kline_list;
  const list = Array.isArray(rawList) ? rawList : [];
  const precision = object(data).volume_precision ?? 0;
  const scale =
    typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 12
      ? 10 ** precision
      : null;
  const byTime = new Map<number, CandleBar>();
  for (const item of list) {
    const row = object(item);
    const moment = parseShanghaiTime(row.time_key ?? row.date);
    const open = typeof row.open === 'number' && Number.isFinite(row.open) && row.open > 0 ? row.open : null;
    const high = typeof row.high === 'number' && Number.isFinite(row.high) && row.high > 0 ? row.high : null;
    const low = typeof row.low === 'number' && Number.isFinite(row.low) && row.low > 0 ? row.low : null;
    const close =
      typeof row.close === 'number' && Number.isFinite(row.close) && row.close > 0 ? row.close : null;
    if (
      moment === null ||
      !Number.isFinite(moment) ||
      open === null ||
      high === null ||
      low === null ||
      close === null
    )
      continue;
    const volume =
      typeof row.volume === 'number' && Number.isFinite(row.volume) && row.volume >= 0 && scale
        ? row.volume / scale
        : null;
    const turnover =
      typeof row.turnover === 'number' && Number.isFinite(row.turnover) && row.turnover >= 0
        ? row.turnover
        : null;
    const prevClose =
      typeof row.last_close === 'number' && Number.isFinite(row.last_close) && row.last_close > 0
        ? row.last_close
        : null;
    const turnoverRate =
      typeof row.turnover_rate === 'number' && Number.isFinite(row.turnover_rate) && row.turnover_rate !== 0
        ? row.turnover_rate
        : null;
    const tradingDate = chinaClock(moment).date;
    if (!isMinutePeriod(period) && tradingDate === today && !todayClosed) continue;
    const bar = validateBar({
      time: periodStart(period, moment),
      tradingDate,
      open,
      high,
      low,
      close,
      volume,
      turnover,
      prevClose,
      turnoverRate,
      completed: isMinutePeriod(period) ? true : tradingDate !== today || todayClosed,
    });
    if (bar) byTime.set(bar.time, bar);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export class KlineService {
  private readonly cache = new Map<string, CacheEntry>();
  private epoch = 0;
  private viewing: ChartQuery | null = null;
  private curKlineDenied = false;
  private curKlineNextAt = 0;
  private curKlinePending?: Promise<void>;

  constructor(private readonly hooks: KlineHooks) {}

  async historicalMinutes(symbol: string, date: string) {
    const epoch = this.epoch;
    const params = {
      start: date,
      end: shiftDay(date, 1),
      ktype: String(historyKtype('1m')),
      autype: String(autypeOf('none')),
    };
    let bars: CandleBar[] = [];
    let token = '';
    const seen = new Set<string>();
    do {
      const query = token ? { ...params, page_token: token } : params;
      const body = await this.hooks.request(symbol + '/history-kline', query);
      if (epoch !== this.epoch) throw new Error('行情会话已切换，请重新查询。');
      const data = unwrapBody(body);
      const page = parseKlineBars(data, '1m', this.hooks.today(), this.hooks.todayClosed());
      bars = mergeBars(
        bars,
        page.filter(bar => bar.tradingDate === date),
      );
      const pagination = object(object(body).pagination);
      if (!pagination.has_more) break;
      const next = pagination.next_page_token;
      if (typeof next !== 'string' || !next || seen.has(next)) throw new Error('分时数据分页异常。');
      token = next;
      seen.add(token);
    } while (token);
    return bars;
  }

  private key(symbol: string, period: ChartPeriod, adjustment: Adjustment) {
    return symbol + '|' + period + '|' + adjustment;
  }

  reset() {
    this.epoch++;
    this.cache.clear();
    this.viewing = null;
    // 重新授权后权限可能变化，当前 K 线探测恢复尝试。
    this.curKlineDenied = false;
    this.curKlineNextAt = 0;
    this.curKlinePending = undefined;
  }

  setViewing(query: ChartQuery | null) {
    this.viewing = query;
  }

  get viewingQuery(): ChartQuery | null {
    return this.viewing;
  }

  private ensure(key: string): CacheEntry {
    let entry = this.cache.get(key);
    if (!entry) {
      entry = emptyEntry();
      this.cache.set(key, entry);
    }
    // LRU：访问后移到队尾，超限时淘汰最旧的一组，避免淘汰正在查看的数据。
    this.cache.delete(key);
    this.cache.set(key, entry);
    while (this.cache.size > CACHE_GROUPS) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return entry;
  }

  private paused(entry: CacheEntry, now: number) {
    return !!entry.pending || entry.blocked || now < entry.nextAttemptAt;
  }

  private due(entry: CacheEntry, query: ChartQuery, trading: boolean) {
    const now = this.hooks.now();
    if (this.paused(entry, now)) return false;
    const today = this.hooks.today();
    if (query.before !== undefined) {
      return entry.bars.length > 0 && entry.hasMore && entry.lastBefore !== query.before;
    }
    if (entry.status !== 'ready') return true;
    if (entry.day !== today) return true;
    if (isMinutePeriod(query.period)) return trading && now - entry.fetchedAt >= minuteRefreshMs;
    if (!entry.confirmedClose && this.hooks.todayClosed()) return true;
    return trading && now - entry.fetchedAt >= dailyRefreshMs;
  }

  private params(entry: CacheEntry, query: ChartQuery): Record<string, string> {
    const ktype = historyKtype(query.period);
    if (ktype === null) return { request_section: 'NORMAL' };
    const params: Record<string, string> = {
      end: isMinutePeriod(query.period) ? shiftDay(this.hooks.today(), 1) : this.hooks.today(),
      ktype: String(ktype),
      autype: String(autypeOf(query.adjustment)),
      num: String(Math.min(Math.max(query.count, 20), 370)),
    };
    if (query.before !== undefined) {
      delete params.end;
      Object.assign(params, entry.cursor ?? { next_time: String(entry.bars[0].time - 1000) });
    }
    return params;
  }

  load(entry: CacheEntry, query: ChartQuery, background = false) {
    const epoch = this.epoch;
    const seq = ++entry.seq;
    entry.status = entry.status === 'ready' ? 'ready' : 'loading';
    entry.pending = (async () => {
      try {
        const body = await this.hooks.request(query.symbol + '/history-kline', this.params(entry, query));
        const data = unwrapBody(body);
        if (epoch !== this.epoch || seq !== entry.seq) return;
        const bars = parseKlineBars(data, query.period, this.hooks.today(), this.hooks.todayClosed());
        const pagination = object(object(body).pagination);
        const token = pagination.next_page_token;
        const nextTime = Number(data.next_time);
        const cursor =
          typeof token === 'string' && token
            ? { page_token: token }
            : Number.isSafeInteger(nextTime) && nextTime > 0
              ? { next_time: String(nextTime) }
              : null;
        const fullPage =
          Array.isArray(data.kline_list) &&
          data.kline_list.length >= Math.min(Math.max(query.count, 20), 370);
        // 刷新时新数据覆盖重叠区间；历史分页时旧页先放入，已有较新数据保持优先。
        const beforeCount = entry.bars.length;
        entry.bars = query.before !== undefined ? mergeBars(bars, entry.bars) : mergeBars(entry.bars, bars);
        // 刷新首页时不能覆盖已经翻到更早位置的游标。
        if (query.before !== undefined || !beforeCount || (bars[0] && bars[0].time <= entry.bars[0].time)) {
          entry.cursor = cursor;
          entry.hasMore =
            pagination.has_more !== false &&
            (!!cursor || fullPage) &&
            (query.before === undefined || entry.bars.length > beforeCount);
        }
        if (entry.bars.length >= CACHE_BARS) {
          entry.bars = entry.bars.slice(-CACHE_BARS);
          entry.hasMore = false;
        }
        if (query.before === undefined) entry.fetchedAt = this.hooks.now();
        entry.day = this.hooks.today();
        entry.confirmedClose = this.hooks.todayClosed();
        entry.lastBefore = query.before ?? null;
        entry.blocked = false;
        entry.attempts = 0;
        entry.nextAttemptAt = 0;
        entry.status = entry.bars.length ? 'ready' : 'empty';
        entry.note = entry.bars.length ? '' : '暂无K线数据';
      } catch (error) {
        if (epoch !== this.epoch || seq !== entry.seq) return;
        this.fail(entry, error);
      } finally {
        if (epoch === this.epoch) {
          entry.pending = undefined;
          this.hooks.changed(background);
        }
      }
    })();
    void entry.pending;
  }

  private fail(entry: CacheEntry, error: unknown) {
    const failure = classifyRequestError(error);
    const now = this.hooks.now();
    if (failure.kind === 'denied') {
      entry.blocked = true;
      entry.note = 'K线数据权限不足';
      if (entry.status !== 'ready' || !entry.bars.length) entry.status = 'denied';
      return;
    }
    if (failure.kind === 'ratelimit') {
      entry.nextAttemptAt = now + (failure.retryAfterMs ?? rateLimitDefaultMs);
      entry.note = entry.bars.length ? '请求过于频繁，稍后自动重试' : '行情查询过于频繁，请稍后再试。';
      if (!entry.bars.length) entry.status = 'error';
      return;
    }
    entry.attempts++;
    entry.nextAttemptAt = now + Math.min(backoffMaxMs, backoffBaseMs * 2 ** Math.min(entry.attempts, 4));
    if (entry.bars.length) {
      entry.note = '更新失败，显示 ' + fullClock(entry.fetchedAt || now) + ' 的数据';
      return;
    }
    entry.status = 'error';
    entry.note = failure.message;
  }

  private view(query: ChartQuery, entry: CacheEntry): KlinePage {
    const startedAt = entry.fetchedAt || this.hooks.now();
    const label = query.period === 'intraday' ? '分时' : adjustmentLabel[query.adjustment];
    return {
      query,
      bars: entry.bars,
      hasMore: entry.hasMore,
      asOf: startedAt,
      note: entry.note ? label + ' · ' + entry.note : label,
      status: entry.status,
    };
  }

  // 返回该查询当前缓存页；必要时发起初始加载或分页请求。refresh=true 绕过缓存新鲜度与拒权暂停。
  async page(query: ChartQuery, trading: boolean): Promise<KlinePage> {
    const epoch = this.epoch;
    const force = query.refresh === true;
    const entry = this.ensure(this.key(query.symbol, query.period, query.adjustment));
    if (entry.pending) await entry.pending;
    if (epoch !== this.epoch) return this.view(query, entry);
    if (force && !entry.pending) {
      entry.blocked = false;
      entry.attempts = 0;
      entry.nextAttemptAt = 0;
      if (query.before === undefined) entry.lastBefore = null;
      this.load(entry, { ...query, refresh: undefined });
    } else if (this.due(entry, query, trading)) {
      this.load(entry, query);
    }
    if (entry.pending) await entry.pending;
    return this.view(query, entry);
  }

  // 周期收尾、持续查看与官方当前价校准（仅当前查看的查询）。
  tick(ctx: { visible: boolean; trading: boolean }) {
    if (!ctx.visible || !this.viewing) return;
    const now = this.hooks.now();
    const epoch = this.epoch;
    const entry = this.cache.get(this.key(this.viewing.symbol, this.viewing.period, this.viewing.adjustment));
    if (
      entry &&
      epoch === this.epoch &&
      !this.paused(entry, now) &&
      now - entry.fetchedAt >= minuteRefreshMs
    ) {
      // 非交易时段停止高频刷新（校准仍由下面的 cur-kline 分支在交易时段处理）。
      if (!ctx.trading && (entry.confirmedClose || !this.hooks.todayClosed())) return;
      this.load(entry, { ...this.viewing, refresh: false }, true);
    }
    // 后复权价格不与原始报价混用。
    if (this.viewing.adjustment === 'backward' || this.viewing.period === 'intraday') return;
    if (ctx.trading && !this.curKlineDenied && !this.curKlinePending && now >= this.curKlineNextAt) {
      const viewing = this.viewing;
      this.curKlineNextAt = now + minuteRefreshMs;
      this.curKlinePending = (async () => {
        try {
          const body = await this.hooks.request(viewing.symbol + '/cur-kline', {
            num: '1',
            ktype: String(historyKtype(viewing.period)),
            autype: viewing.adjustment === 'forward' ? '3' : '0',
          });
          if (epoch !== this.epoch || viewing !== this.viewing) return;
          const rows = unwrapBody(body).kline_list;
          const row = object(Array.isArray(rows) ? rows.at(-1) : null);
          const price = row.close_price;
          const time = parseShanghaiTime(row.time_key);
          if (
            typeof price !== 'number' ||
            !Number.isFinite(price) ||
            price <= 0 ||
            time == null ||
            !Number.isFinite(time) ||
            periodStart(viewing.period, time) !== periodStart(viewing.period, this.hooks.now())
          )
            return;
          this.hooks.onCurrentBar?.(viewing.symbol, price, time);
        } catch (error) {
          if (
            epoch === this.epoch &&
            viewing === this.viewing &&
            classifyRequestError(error).kind === 'denied'
          )
            this.curKlineDenied = true;
        } finally {
          if (epoch === this.epoch) this.curKlinePending = undefined;
        }
      })();
      void this.curKlinePending;
    }
  }
}

function shiftDay(date: string, days: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.parse(date + 'T00:00:00+08:00') + days * 86_400_000));
}

function fullClock(at: number): string {
  const clock = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return clock.format(at);
}
