import type { Adjustment, CandleBar, ChartPeriod, ChartQuery, KlinePage } from './kline';
import type { DailyProfit, PositionBook, PositionCommand, PositionPrefs } from './positions';
import type { ChartPrefs } from './chart-prefs';

export type Mode = 'demo' | 'live';
// chart 为独立大图模式：复用当前窗口展示完整图表工作区。
export type WindowLayout = 'compact' | 'expanded' | 'chart';
export type Direction = 'above' | 'below';
export type Metric = 'price' | 'change';
// 各页面互相独立的排序方式：custom 为用户拖拽出的自定义顺序。
export type SortPage = 'watch' | 'groups' | 'members';
export type SortMode = 'custom' | 'change-asc' | 'change-desc';
export type WatchColumn = 'name' | 'price' | 'delta' | 'change';
export type WatchSort = 'custom' | `${WatchColumn}-${'asc' | 'desc'}`;
export interface SortSettings { watch: WatchSort; groups: SortMode; members: SortMode }

export function validSort(page: SortPage, mode: unknown): mode is WatchSort {
  if (page !== 'watch' && page !== 'groups' && page !== 'members') return false;
  if (mode === 'custom' || mode === 'change-asc' || mode === 'change-desc') return true;
  return page === 'watch' && typeof mode === 'string' && /^(name|price|delta)-(asc|desc)$/.test(mode);
}

export function nextWatchSort(mode: WatchSort, column: WatchColumn): WatchSort {
  const first: WatchSort = column === 'name' ? 'name-asc' : `${column}-desc`;
  const second: WatchSort = column === 'name' ? 'name-desc' : `${column}-asc`;
  return mode === first ? second : mode === second ? 'custom' : first;
}

const compareNames = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true }).compare;
export function sortWatch(stocks: Stock[], quotes: Record<string, Quote>, mode: WatchSort) {
  if (mode === 'custom') return stocks;
  const direction = mode.endsWith('-asc') ? 1 : -1;
  const value = (stock: Stock) => {
    const q = quotes[stock.symbol];
    if (!q) return null;
    if (mode.startsWith('price-')) return q.price;
    return mode.startsWith('delta-') ? quoteChangeAmount(q) : quoteValue(q, 'change');
  };
  return [...stocks].sort((a, b) => {
    if (mode.startsWith('name-')) return direction * compareNames(a.name || a.symbol.slice(3), b.name || b.symbol.slice(3));
    const left = value(a);
    const right = value(b);
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return direction * (left - right);
  });
}

export interface Stock {
  symbol: string;
  name: string;
  // 是否加入首页自选。false 表示股票只存在于分组中（或已取消关注但仍有分组/提醒）。
  pinned: boolean;
}

export interface Group {
  id: string;
  name: string;
  // 成员代码按用户自定义顺序排列；一只股票可同时属于多个分组。
  symbols: string[];
  // 记住上次展开状态，默认折叠。
  collapsed: boolean;
}
export interface Quote {
  snapshot?: true;
  symbol: string;
  price: number;
  prevClose: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  suspended: boolean;
  at: number;
  receivedAt: number;
}
export type DetailTab = 'overview' | 'technical';
export type DetailChartResource = 'intraday' | 'kline';
export type DetailStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'denied' | 'error';

export interface Rule {
  id: string;
  symbol: string;
  metric: Metric;
  direction: Direction;
  threshold: number;
}
export interface Alert extends Rule {
  name: string;
  mode: Mode;
  price: number;
  value: number;
  at: number;
}
export interface Connection {
  phase: 'demo' | 'idle' | 'authorizing' | 'connecting' | 'connected' | 'retrying' | 'error';
  message: string;
}

// 详情页单个数据资源（快照 / 分时 / 日线）的状态。at 为数据自身时间，fetchedAt 为取回时间，note 为可直接展示的安全提示。
export interface DetailResourceView {
  status: DetailStatus;
  at: number;
  fetchedAt: number;
  note: string;
}

// 行情快照解析结果。null 表示缺失或无效（分母无效、文档用 0 表示无数据等），渲染层统一显示「—」。
export interface DetailSnapshotData {
  symbol: string;
  updateTime: number;
  last: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  volume: number | null;
  turnover: number | null;
  avgPrice: number | null;
  turnoverRate: number | null;
  amplitude: number | null;
  volumeRatio: number | null;
  bidPrice: number | null;
  askPrice: number | null;
  bidAskRatio: number | null;
  pe: number | null;
  peTtm: number | null;
  pb: number | null;
  dividendTtm: number | null;
  totalMarketVal: number | null;
  circularMarketVal: number | null;
  issuedShares: number | null;
  outstandingShares: number | null;
  change5: number | null;
  change20: number | null;
  change60: number | null;
}

export interface IntradayPoint { t: number; p: number; volume?: number; average?: number }
export interface IntradaySeries {
  date: string;
  prevClose: number | null;
  points: IntradayPoint[];
}
export interface KlineBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnoverRate: number | null;
}
export interface KlineSeries {
  asOf: string;
  bars: KlineBar[];
}

export interface DetailView {
  symbol: string;
  tab: DetailTab;
  snapshot: DetailResourceView;
  intraday: DetailResourceView;
  kline: DetailResourceView & { asOf: string; bars: number };
  data: DetailSnapshotData | null;
}

// 形成中 K 线的小步更新：仅随真实有效报价推进，绝不进入提醒管线。
export interface ChartTick {
  symbol: string;
  period: ChartPeriod;
  adjustment: Adjustment;
  forming: CandleBar | null;
  seq: number;
}

export interface ViewState {
  positions: PositionBook[];
  positionPrefs: PositionPrefs;
  hidePositions: boolean;
  layout: WindowLayout;
  mode: Mode;
  authorized: boolean;
  authorizationMessage: string;
  connection: Connection;
  session: string;
  activeSession: boolean;
  stocks: Stock[];
  groups: Group[];
  sorts: SortSettings;
  quotes: Record<string, Quote>;
  subscriptions: Record<string, string>;
  series: Record<string, IntradayPoint[]>;
  profits: Record<string, DailyProfit>;
  profitError: boolean;
  detail: DetailView | null;
  chartPrefs: ChartPrefs;
  chartTick: ChartTick | null;
  chartRevision: number;
  pushTest?: PushTest;
}
export const probeSymbols = ['SH.600519', 'SZ.000001'] as const;

export interface ProbeSubscription {
  symbol: typeof probeSymbols[number];
  status: 'waiting' | 'pending' | 'accepted' | 'rejected';
  response?: string;
  frames: number;
  lastAt?: number;
  updated: boolean;
}

export interface PushTest {
  stage: 'token' | 'connect' | 'auth' | 'subscribe' | 'observe' | 'done';
  connected: boolean;
  authenticated: boolean;
  error?: string;
  subscriptions: ProbeSubscription[];
}

export type QuoteLevel = 'NONE' | 'LV1' | 'LV2' | 'LV3' | 'SF';

export interface QuoteDiagnostics {
  granted: boolean | null;
  sh: QuoteLevel | null;
  sz: QuoteLevel | null;
  total: number | null;
  used: number | null;
  remaining: number | null;
  permissionError?: string;
  quotaError?: string;
}

export type Command =
  | PositionCommand
  | { type: 'position-prefs'; mode: Mode; prefs: PositionPrefs }
  | { type: 'position-privacy'; mode: Mode; hidden: boolean }
  | { type: 'quote-diagnostics' }
  | { type: 'start-push-test' }
  | { type: 'clear-push-test' }
  | { type: 'add'; symbol: string; name: string }
  | { type: 'remove'; symbol: string }
  | { type: 'mode'; mode: Mode }
  | { type: 'authorize' }
  | { type: 'notification-shortcut' }
  | { type: 'close-window' }
  | { type: 'window-layout'; layout: WindowLayout }
  | { type: 'reconnect' }
  | { type: 'detail-target'; symbol: string | null; tab: DetailTab }
  | { type: 'detail-refresh' }
  | { type: 'detail-chart'; resource: DetailChartResource }
  | { type: 'groups-view'; visible: boolean }
  | { type: 'watch-order'; symbols: string[] }
  | { type: 'sort-mode'; page: 'watch'; mode: WatchSort }
  | { type: 'sort-mode'; page: 'groups' | 'members'; mode: SortMode }
  | { type: 'group-add'; name: string }
  | { type: 'group-rename'; id: string; name: string }
  | { type: 'group-delete'; id: string }
  | { type: 'group-collapsed'; id: string; collapsed: boolean }
  | { type: 'groups-collapse'; collapsed: boolean }
  | { type: 'group-order'; ids: string[] }
  // 分组内拖拽排序时 from 与 to 相同；从自选加入分组时 from 为 null；before 为 null 表示追加到末尾。
  | { type: 'group-move'; symbol: string; from: string | null; to: string; before: string | null }
  | { type: 'group-add-stock'; id: string; symbol: string; name: string }
  | { type: 'group-remove-stock'; id: string; symbol: string }
  // 图表：按需批量取 K 线分页；保存图表偏好。
  | { type: 'kline-data'; query: ChartQuery }
  | { type: 'chart-prefs'; patch: Record<string, unknown> };

// run 的返回值除了错误提示外，可按需返回图表用的批量数据（分时、日 K），避免 ViewState 反复携带整份历史。
export interface CommandResult {
  diagnostics?: QuoteDiagnostics;
  error?: string;
  intraday?: IntradaySeries | null;
  kline?: KlineSeries | null;
  klinePage?: KlinePage | null;
}
export interface DesktopApi {
  getState(): Promise<ViewState>;
  run(command: Command): Promise<CommandResult>;
  onState(listener: (state: ViewState) => void): () => void;
}

export const staleAfter = 45_000;
export const quotePermissionDenied = '行情权限不足';
const exchangeTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});

export function chinaClock(at: number) {
  const p = Object.fromEntries(exchangeTime.formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: p.year + '-' + p.month + '-' + p.day, minute: Number(p.hour) * 60 + Number(p.minute), weekend: ['Sat', 'Sun'].includes(p.weekday) };
}

export function sessionStatus(at: number, tradingDay: boolean | null) {
  const { minute, weekend } = chinaClock(at);
  if (weekend || tradingDay === false) return { label: '休市', active: false };
  if (minute < 555) return { label: '盘前', active: false };
  if (minute < 570) return { label: '竞价时段', active: false };
  if (minute < 690 || (minute >= 780 && minute < 900)) {
    return { label: tradingDay ? '交易中' : '常规交易时段 · 日历待确认', active: true };
  }
  if (minute < 780) return { label: '午间休市', active: false };
  return { label: '已收盘', active: false };
}

export function priceDigits(symbol: string): 2 | 3 {
  return /^(SH\.5|SZ\.1[568])/.test(symbol) ? 3 : 2;
}

export function normalizeSymbol(input: string): string {
  const value = input.trim().toUpperCase();
  const explicit = /^(SH|SZ)\.?(\d{6})$/.exec(value);
  if (explicit) return explicit[1] + '.' + explicit[2];
  const suffix = /^(\d{6})\.(SH|SZ)$/.exec(value);
  if (suffix) return suffix[2] + '.' + suffix[1];
  if (/^[56]\d{5}$/.test(value)) return 'SH.' + value;
  if (/^1[568]\d{4}$/.test(value)) return 'SZ.' + value;
  if (/^[03]\d{5}$/.test(value)) return 'SZ.' + value;
  throw new Error('请输入沪深代码，例如 600519、510300 或 159915。');
}

export function quoteValue(quote: Quote, metric: Metric): number | null {
  if (metric === 'price') return quote.price;
  if (!quote.prevClose || quote.prevClose <= 0) return null;
  return Math.round(((quote.price / quote.prevClose - 1) * 100) * 1e6) / 1e6;
}

export function quoteChangeAmount(quote: Quote): number | null {
  if (!quote.prevClose || quote.prevClose <= 0) return null;
  return Math.round((quote.price - quote.prevClose) * 1e6) / 1e6;
}

// 分组等权平均涨跌幅：仅统计有有效涨跌幅的成员，全部缺失时返回 null。
export function equalWeightChange(symbols: string[], quotes: Record<string, Quote>): number | null {
  let sum = 0;
  let count = 0;
  for (const symbol of symbols) {
    const quote = quotes[symbol];
    if (!quote) continue;
    const value = quoteValue(quote, 'change');
    if (value === null) continue;
    sum += value;
    count++;
  }
  return count === 0 ? null : sum / count;
}

export class Crossings {
  private readonly previous = new Map<string, { value: number; at: number }>();

  clear() { this.previous.clear(); }
  forget(id: string) { this.previous.delete(id); }

  update(rule: Rule, quote: Quote, now: number): number | null {
    if (quote.snapshot) return null;
    const value = quoteValue(quote, rule.metric);
    if (value === null || quote.suspended || now - quote.at > staleAfter || quote.at - now > 5_000) {
      this.forget(rule.id);
      return null;
    }
    const previous = this.previous.get(rule.id);
    this.previous.set(rule.id, { value, at: quote.at });
    if (!previous || quote.at - previous.at > staleAfter || chinaClock(previous.at).date !== chinaClock(quote.at).date) return null;
    if (rule.direction === 'above' && previous.value < rule.threshold && value >= rule.threshold) return value;
    if (rule.direction === 'below' && previous.value > rule.threshold && value <= rule.threshold) return value;
    return null;
  }
}

// 先验证目标位置，再更新两组，避免无效拖放导致源组丢失成员。
export function moveMember(source: Group | null, target: Group, symbol: string, before: string | null) {
  if (source && !source.symbols.includes(symbol)) throw new Error('这只股票不在此分组中。');
  const ordered = target.symbols.filter(item => item !== symbol);
  const index = before === null ? ordered.length : ordered.indexOf(before);
  if (index < 0) throw new Error('插入位置无效，请重试。');
  ordered.splice(index, 0, symbol);
  if (source && source !== target) source.symbols = source.symbols.filter(item => item !== symbol);
  target.symbols = ordered;
}
