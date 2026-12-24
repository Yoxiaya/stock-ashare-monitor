import { chinaClock } from '@/shared/domain';
import type {
  DetailChartResource,
  DetailResourceView,
  DetailSnapshotData,
  DetailStatus,
  DetailTab,
  DetailView,
  IntradaySeries,
  KlineSeries,
} from '@/shared/domain';
import { object } from './feed';
import { parseSnapshot, parseIntraday, parseKline } from './detail-parsers';
export { parseSnapshot, parseIntraday, parseKline };
export { demoDetailView } from '@/main/providers/mock/detail';
type Raw = Record<string, unknown>;
export type FailureKind = 'denied' | 'ratelimit' | 'auth' | 'timeout' | 'error';

// 详情接口失败的安全分类。message 均为可直接展示的中文提示，绝不携带原始响应、令牌或回调地址。
export class DetailRequestError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const genericFailure = '行情查询失败，请稍后重试。';

// HTTP 状态码分类，供主进程的请求包装使用。
export function httpFailure(status: number, retryAfterMs?: number): DetailRequestError {
  if (status === 401) return new DetailRequestError('auth', '富途授权已过期，请重新连接富途。');
  if (status === 403) return new DetailRequestError('denied', '行情权限不足');
  if (status === 429)
    return new DetailRequestError('ratelimit', '行情查询过于频繁，请稍后再试。', retryAfterMs ?? 60_000);
  return new DetailRequestError('error', genericFailure);
}

// 响应体 ret_code 分类。ret_msg 不直接展示，避免泄露服务端路径等敏感信息。
export function unwrapBody(body: unknown): Raw {
  const result = object(body);
  const code = Number(result.ret_code);
  if (!Number.isFinite(code)) throw new DetailRequestError('error', genericFailure);
  if (code === 0) return object(result.data);
  const message = typeof result.ret_msg === 'string' ? result.ret_msg : '';
  if (/权限|授权不足|permission|not authorized|unauthorized/i.test(message)) {
    throw new DetailRequestError('denied', '行情权限不足');
  }
  if (/频|限流|throttl|rate limit|too many|frequen/i.test(message)) {
    throw new DetailRequestError('ratelimit', '行情查询过于频繁，请稍后再试。');
  }
  throw new DetailRequestError('error', genericFailure);
}

// 请求抛出的未知错误统一归类；令牌续期抛出的提示本身已是安全文案。
export function classifyRequestError(error: unknown): DetailRequestError {
  if (error instanceof DetailRequestError) return error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError')
    return new DetailRequestError('timeout', '行情查询超时，请稍后重试。');
  const message = error instanceof Error ? error.message : '';
  if (/重新连接富途|重新授权/.test(message)) return new DetailRequestError('auth', message);
  return new DetailRequestError('error', genericFailure);
}

export interface DetailTickContext {
  visible: boolean;
  trading: boolean;
}

export interface DetailHooks {
  // 返回原始响应体；网络、超时与令牌错误直接抛出，由 classifyRequestError 归类。
  request(path: string, params: Record<string, string>, codeList?: string[]): Promise<unknown>;
  now(): number;
  today(): string;
  // 今天是否已确认为完成收盘的交易日（日线缓存按此失效）。
  todayClosed(): boolean;
  changed(): void;
}

type DetailKind = 'snapshot' | 'intraday' | 'kline';
const snapshotIntervalMs = 30_000;
const intradayIntervalMs = 60_000;
const errorBackoffBaseMs = 5_000;
const errorBackoffMaxMs = 10 * 60_000;
const rateLimitDefaultMs = 60_000;
const manualGapMs = 5_000;

interface ResourceState {
  status: DetailStatus;
  at: number;
  fetchedAt: number;
  note: string;
  day: string;
  blocked: boolean;
  attempts: number;
  nextAttemptAt: number;
  lastAttemptAt: number;
  confirmedClose: boolean;
  seq: number;
  pending?: Promise<void>;
  data?: IntradaySeries | KlineSeries | DetailSnapshotData;
}

interface SymbolRecord {
  symbol: string;
  snapshot: ResourceState;
  intraday: ResourceState;
  kline: ResourceState;
}

function newResource(): ResourceState {
  return {
    status: 'idle',
    at: 0,
    fetchedAt: 0,
    note: '',
    day: '',
    blocked: false,
    attempts: 0,
    nextAttemptAt: 0,
    lastAttemptAt: 0,
    confirmedClose: false,
    seq: 0,
  };
}

function toView(state: ResourceState): DetailResourceView {
  return { status: state.status, at: state.at, fetchedAt: state.fetchedAt, note: state.note };
}

// 详情数据服务：只管理当前标的所需资源，快照与分时按交易时段轮询，日线按完成交易日缓存。
// 通过 tick 注入可见性与交易状态，便于用假请求与时钟测试。
export class DetailService {
  private target: string | null = null;
  private tab: DetailTab = 'overview';
  private epoch = 0;
  private readonly records = new Map<string, SymbolRecord>();

  constructor(private readonly hooks: DetailHooks) {}

  get symbol() {
    return this.target ?? '';
  }
  get currentTab() {
    return this.tab;
  }

  setTarget(symbol: string | null, tab: DetailTab) {
    this.tab = tab;
    this.target = symbol;
  }

  // 切换模式或重新授权后调用：旧缓存按授权会话隔离，全部作废。
  reset() {
    this.epoch++;
    this.records.clear();
  }

  forget(symbol: string) {
    this.records.delete(symbol);
    if (this.target === symbol) this.target = null;
  }

  tick(ctx: DetailTickContext) {
    if (!ctx.visible || !this.target) return;
    const record = this.ensureRecord(this.target);
    if (this.tab === 'overview') {
      if (this.dueWindow(record.snapshot, ctx, snapshotIntervalMs)) this.load(record, 'snapshot');
      if (this.dueWindow(record.intraday, ctx, intradayIntervalMs)) this.load(record, 'intraday');
    } else if (this.dueKline(record.kline)) {
      this.load(record, 'kline');
    }
  }

  // 手动刷新当前子页的资源。返回限流提示文案，undefined 表示已发起。
  refresh(): string | undefined {
    if (!this.target) return undefined;
    const record = this.ensureRecord(this.target);
    const kinds: DetailKind[] = this.tab === 'overview' ? ['snapshot', 'intraday'] : ['kline'];
    const now = this.hooks.now();
    let throttled = false;
    let started = false;
    for (const kind of kinds) {
      const state = record[kind];
      if (state.pending) continue;
      if (state.lastAttemptAt > 0 && now - state.lastAttemptAt < manualGapMs) {
        throttled = true;
        continue;
      }
      // 权限拒绝后允许手动重试；限流等待时间也对手动刷新生效。
      state.blocked = false;
      state.attempts = 0;
      state.nextAttemptAt = 0;
      this.load(record, kind);
      started = true;
    }
    return started || !throttled ? undefined : '刷新过于频繁，请稍后再试。';
  }

  view(): DetailView | null {
    if (!this.target) return null;
    const record = this.ensureRecord(this.target);
    const snapshotData = record.snapshot.data as DetailSnapshotData | undefined;
    const klineData = record.kline.data as KlineSeries | undefined;
    return {
      symbol: this.target,
      tab: this.tab,
      snapshot: toView(record.snapshot),
      intraday: toView(record.intraday),
      kline: {
        ...toView(record.kline),
        asOf: klineData?.asOf ?? '',
        bars: klineData?.bars.length ?? 0,
      },
      data: snapshotData ?? null,
    };
  }

  payload(resource: 'intraday'): IntradaySeries | null;
  payload(resource: 'kline'): KlineSeries | null;
  payload(resource: DetailChartResource): IntradaySeries | KlineSeries | null {
    if (!this.target) return null;
    const record = this.records.get(this.target);
    if (!record) return null;
    const state = resource === 'intraday' ? record.intraday : record.kline;
    if (state.status !== 'ready') return null;
    return (state.data as IntradaySeries | KlineSeries) ?? null;
  }

  private ensureRecord(symbol: string): SymbolRecord {
    let record = this.records.get(symbol);
    if (!record) {
      record = { symbol, snapshot: newResource(), intraday: newResource(), kline: newResource() };
      this.records.set(symbol, record);
    }
    return record;
  }

  private paused(state: ResourceState, now: number) {
    return !!state.pending || state.blocked || now < state.nextAttemptAt;
  }

  // 快照与分时：无数据或出错时重试，有数据后仅在交易时段按间隔刷新；跨交易日重新拉取。
  private dueWindow(state: ResourceState, ctx: DetailTickContext, intervalMs: number) {
    const now = this.hooks.now();
    if (this.paused(state, now)) return false;
    if (state.status === 'idle' || state.status === 'error') return true;
    if (state.day !== this.hooks.today()) return true;
    return ctx.trading && now - state.fetchedAt >= intervalMs;
  }

  // 日线：按最近完成交易日缓存，收盘确认后当天再刷一次。
  private dueKline(state: ResourceState) {
    const now = this.hooks.now();
    if (this.paused(state, now)) return false;
    if (state.status === 'idle' || state.status === 'error') return true;
    if (state.day !== this.hooks.today()) return true;
    return !state.confirmedClose && this.hooks.todayClosed();
  }

  private load(record: SymbolRecord, kind: DetailKind) {
    const epoch = this.epoch;
    const state = record[kind];
    // 请求代次按资源独立记录，快照与分时并发时互不失效。
    const seq = ++state.seq;
    state.lastAttemptAt = this.hooks.now();
    state.status = state.status === 'ready' ? 'ready' : 'loading';
    state.pending = (async () => {
      try {
        let body: unknown;
        if (kind === 'snapshot') body = await this.hooks.request('snapshot', {}, [record.symbol]);
        else if (kind === 'intraday')
          body = await this.hooks.request(record.symbol + '/rt-data', { request_section: 'NORMAL' });
        else
          body = await this.hooks.request(record.symbol + '/history-kline', {
            end: this.hooks.today(),
            ktype: '2',
            autype: '1',
            num: '250',
          });
        const data = unwrapBody(body);
        if (epoch !== this.epoch || seq !== state.seq) return;
        this.apply(record, kind, data);
      } catch (error) {
        if (epoch !== this.epoch || seq !== state.seq) return;
        this.fail(record, kind, error);
      } finally {
        if (epoch === this.epoch) {
          state.pending = undefined;
          this.hooks.changed();
        }
      }
    })();
  }

  private setEmpty(state: ResourceState, note: string) {
    state.status = 'empty';
    state.note = note;
    state.at = 0;
    state.fetchedAt = this.hooks.now();
    state.day = this.hooks.today();
    state.blocked = false;
    state.attempts = 0;
    state.nextAttemptAt = 0;
    state.data = undefined;
  }

  private apply(record: SymbolRecord, kind: DetailKind, data: unknown) {
    const state = record[kind];
    const now = this.hooks.now();
    state.blocked = false;
    state.attempts = 0;
    state.nextAttemptAt = 0;
    if (kind === 'snapshot') {
      const parsed = parseSnapshot(data, record.symbol);
      if (!parsed) {
        this.setEmpty(state, '行情快照暂无数据');
        return;
      }
      state.status = 'ready';
      state.at = parsed.updateTime;
      state.fetchedAt = now;
      state.day = chinaClock(parsed.updateTime || now).date;
      state.note = '';
      state.data = parsed;
      return;
    }
    if (kind === 'intraday') {
      const parsed = parseIntraday(data, record.symbol);
      if (!parsed) {
        this.setEmpty(state, '暂无分时数据，可能处于休市时段');
        return;
      }
      state.status = 'ready';
      state.at = parsed.points[parsed.points.length - 1].t;
      state.fetchedAt = now;
      state.day = parsed.date;
      state.note = '';
      state.data = parsed;
      return;
    }
    const parsed = parseKline(data, this.hooks.today().replace(/-/g, ''), this.hooks.todayClosed());
    if (!parsed) {
      this.setEmpty(state, '暂无日线数据');
      return;
    }
    state.status = 'ready';
    state.at = now;
    state.fetchedAt = now;
    state.day = this.hooks.today();
    state.confirmedClose = this.hooks.todayClosed();
    state.note = '';
    state.data = parsed;
  }

  private fail(record: SymbolRecord, kind: DetailKind, error: unknown) {
    const state = record[kind];
    const failure = classifyRequestError(error);
    const now = this.hooks.now();
    if (failure.kind === 'denied') {
      // 只有明确的权限错误才标记权限不足，并停止轮询，保留手动重试入口。
      state.blocked = true;
      state.note = kind === 'kline' ? '日线暂不可用：行情权限不足' : '行情权限不足';
      if (state.status !== 'ready' || state.day !== this.hooks.today()) {
        state.status = 'denied';
        state.at = 0;
        state.data = undefined;
      }
      return;
    }
    if (failure.kind === 'ratelimit') {
      state.nextAttemptAt = now + (failure.retryAfterMs ?? rateLimitDefaultMs);
      if (state.status === 'ready' && state.day === this.hooks.today()) {
        state.note = '请求过于频繁，稍后自动重试';
      } else {
        state.status = 'error';
        state.note = failure.message;
      }
      return;
    }
    state.attempts++;
    state.nextAttemptAt =
      now + Math.min(errorBackoffMaxMs, errorBackoffBaseMs * 2 ** Math.min(state.attempts, 4));
    if (state.status === 'ready' && state.day === this.hooks.today() && failure.kind !== 'auth') {
      // 保留同股同日旧数据，渲染层会显示原更新时间和失败提示。
      state.note = '更新失败，稍后自动重试';
      return;
    }
    state.status = 'error';
    state.note = failure.message;
  }
}
