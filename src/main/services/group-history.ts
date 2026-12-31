import { chinaClock, type GroupSeries } from '@/shared/domain';
import { demoDaily, demoMinutes } from '@/shared/demo-kline';
import { autypeOf, historyKtype } from '@/shared/kline';
import { classifyRequestError, parseIntraday, unwrapBody } from '../providers/futu/detail';
import { parseKlineBars } from '../providers/futu/kline';
import type { MarketState } from '../state/market';

const MANUAL_COOLDOWN_MS = 5000;
const CACHE_LIMIT = 160;
const MINUTE_MS = 60_000;
const QUIET_REFRESH_MS = 15 * MINUTE_MS;
const DAILY_COUNT = 370;
const DEFAULT_PRICE = 20;
type Kind = GroupSeries['kind'];
type Request = (path: string, params: Record<string, string>) => Promise<unknown>;
type Result = { groupSeries: GroupSeries } | { error: string };
interface Entry {
  result: Promise<Result>;
  expires: number;
  created: number;
  session: string;
}

function simulated(symbol: string, kind: Kind, date: string, previous: number): GroupSeries {
  const bars = demoDaily(symbol, date, previous, DAILY_COUNT);
  if (kind === 'daily')
    return { kind, prices: bars.map(bar => ({ date: bar.tradingDate, price: bar.close })) };
  const day = { ...bars.at(-1)!, tradingDate: date, prevClose: previous };
  const minutes = demoMinutes('group:' + symbol, date, 1, [day]).filter(bar => bar.time <= Date.now());
  return {
    kind,
    series: { date, prevClose: previous, points: minutes.map(bar => ({ t: bar.time, p: bar.close })) },
  };
}

async function loadLive(
  request: Request,
  symbol: string,
  kind: Kind,
  today: string,
  closed: boolean,
): Promise<Result> {
  if (kind === 'intraday') {
    const body = await request(symbol + '/rt-data', { request_section: 'NORMAL' });
    const series = parseIntraday(unwrapBody(body), symbol);
    return series ? { groupSeries: { kind, series } } : { error: '暂无分时数据' };
  }
  const body = await request(symbol + '/history-kline', {
    end: today,
    ktype: String(historyKtype('1d')),
    autype: String(autypeOf('forward')),
    num: String(DAILY_COUNT),
  });
  const prices = parseKlineBars(unwrapBody(body), '1d', today, closed).map(bar => ({
    date: bar.tradingDate,
    price: bar.close,
  }));
  return prices.length ? { groupSeries: { kind, prices } } : { error: '暂无日线数据' };
}

// 分组与个股详情的目标、分页游标相互独立。同一股票跨分组共用在途请求。
export class GroupHistory {
  private readonly cache = new Map<string, Entry>();
  private epoch = 0;
  private pausedUntil = 0;
  constructor(
    private readonly state: Pick<MarketState, 'session' | 'mode' | 'quotes'>,
    private readonly request: Request,
  ) {}
  reset() {
    this.epoch++;
    this.cache.clear();
    this.pausedUntil = 0;
  }
  forget(symbol: string) {
    this.cache.delete('intraday:' + symbol);
    this.cache.delete('daily:' + symbol);
  }
  async query(symbol: string, kind: Kind, refresh = false): Promise<Result> {
    const now = Date.now();
    const date = chinaClock(now).date;
    const key = kind + ':' + symbol;
    const { label, active } = this.state.session();
    const session = [this.state.mode, date, label].join('/');
    const cached = this.cache.get(key);
    const reusable =
      cached && (cached.expires === Infinity || now - cached.created < MANUAL_COOLDOWN_MS || !refresh);
    if (reusable && cached.session === session && cached.expires > now) {
      const response = await cached.result;
      return this.cache.get(key)?.result === cached.result ? response : { error: '行情已切换' };
    }
    if (now < this.pausedUntil) return { error: '行情请求已限流，请稍后重试' };
    const result = this.load(symbol, kind, date, label === '已收盘', this.epoch);
    this.cache.delete(key);
    this.cache.set(key, { session, result, created: now, expires: Infinity });
    if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
    const response = await result;
    if (this.cache.get(key)?.result !== result) return { error: '行情已切换' };
    const interval =
      'error' in response ? MINUTE_MS : kind === 'intraday' && active ? MINUTE_MS : QUIET_REFRESH_MS;
    this.cache.set(key, { session, result, created: now, expires: now + interval });
    return response;
  }
  private async load(
    symbol: string,
    kind: Kind,
    date: string,
    closed: boolean,
    epoch: number,
  ): Promise<Result> {
    try {
      if (this.state.mode === 'demo') {
        const price = this.state.quotes[symbol]?.prevClose;
        return { groupSeries: simulated(symbol, kind, date, price && price > 0 ? price : DEFAULT_PRICE) };
      }
      return await loadLive(this.request, symbol, kind, date, closed);
    } catch (error) {
      const failure = classifyRequestError(error);
      if (epoch === this.epoch && failure.kind === 'ratelimit')
        this.pausedUntil = Date.now() + (failure.retryAfterMs ?? MINUTE_MS);
      return { error: failure.message };
    }
  }
}
