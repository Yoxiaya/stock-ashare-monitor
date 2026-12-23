import { app, BrowserWindow, ipcMain, Menu, nativeImage, powerMonitor, safeStorage, screen, shell, Tray } from 'electron';
import { adjustProfitFee, dailyProfit, type DailyProfit, changeBooks, positionFields, quantityOf, type PositionBook, type PositionPrefs } from '../shared/positions';
import { randomUUID } from 'node:crypto';
import { mkdirSync, watch } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chinaClock, moveMember, normalizeSymbol, priceDigits, quotePermissionDenied, sessionStatus, validSort } from '../shared/domain';
import type { Alert, ChartTick, Command, Connection, Group, Mode, Quote, Rule, SortSettings, Stock, ViewState, WindowLayout } from '../shared/domain';
import { FormingTracker, isAdjustment, isChartPeriod } from '../shared/kline';
import { defaultChartPrefs, normalizeChartPrefs } from '../shared/chart-prefs';
import type { ChartPrefs } from '../shared/chart-prefs';
import { demoKlinePage } from '../shared/demo-kline';
import { FutuFeed, object, parseQuote } from './providers/futu/feed';
import { DetailService, demoDetailView, httpFailure } from './providers/futu/detail';
import { QuotePolling } from './providers/futu/quote-polling';
import { PushProbe } from './providers/futu/push-test';
import { queryDiagnostics } from './providers/futu/permissions';
import { KlineService } from './providers/futu/kline';
import { authorizeFutu, refreshCredentials } from './providers/futu/oauth';
import type { Credentials } from './providers/futu/oauth';
import { parseSavedGrant, WindowsGrantStore } from './providers/futu/credential-store';
import type { SavedGrant } from './providers/futu/credential-store';

const development = app.commandLine.hasSwitch('ashare-monitor-dev');
const displayName = development ? '随笺 Dev' : '随笺';
// 在申请单实例锁前统一到打包版目录，避免两个进程用各自的内存快照覆盖同一份数据。
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = join(app.getPath('appData'), 'A股盯盘');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
const appId = development ? 'com.ashare.monitor.dev' : 'com.ashare.monitor';
const toastClsid = development ? 'A4939BB7-9909-4B44-99B1-F0E93082CFD2' : '6C11EE78-F62A-420E-AC4A-3756148B9C01';
const iconPath = join(__dirname, 'icon.png');
const sample = [
  { symbol: 'SH.600519', name: '贵州茅台', price: 1468.52, close: 1451.30 },
  { symbol: 'SZ.300750', name: '宁德时代', price: 268.42, close: 263.61 },
  { symbol: 'SH.601318', name: '中国平安', price: 54.68, close: 55.02 },
  { symbol: 'SZ.000333', name: '美的集团', price: 72.18, close: 71.56 },
  { symbol: 'SZ.002594', name: '比亚迪', price: 102.36, close: 103.42 },
  { symbol: 'SH.600036', name: '招商银行', price: 42.82, close: 42.54 },
];
interface Saved {
  positions: PositionBook[];
  positionPrefs: PositionPrefs;
  hidePositions: boolean;
  stocks: Stock[];
  rules: Rule[];
  alerts: Alert[];
  groups: Group[];
  sorts: SortSettings;
}
const defaultSorts: SortSettings = { watch: 'custom', groups: 'custom', members: 'custom' };
const empty: Saved = { positions: [], positionPrefs: { daily: false, sort: null }, hidePositions: false, stocks: [], rules: [], alerts: [], groups: [], sorts: defaultSorts };
const defaultDemo: Saved = {
  ...empty,
  stocks: [
    ...sample.map(({ symbol, name }) => ({ symbol, name, pinned: true })),
    { symbol: 'SZ.300014', name: '亿纬锂能', pinned: false },
  ],
  rules: [],
  groups: [
    { id: 'demo-group-liquor', name: '白酒', symbols: ['SH.600519'], collapsed: true },
    { id: 'demo-group-energy', name: '新能源', symbols: ['SZ.300750', 'SZ.300014', 'SZ.002594'], collapsed: false },
    { id: 'demo-group-bank', name: '银行', symbols: ['SH.600036'], collapsed: true },
  ],
};

let window: BrowserWindow | undefined;
const compactSize = { width: 280, height: 480, minWidth: 280, minHeight: 270 };
let layout: WindowLayout = 'compact';
let compactBounds: Electron.Rectangle | undefined;
let expandedBounds: Electron.Rectangle | undefined;
let chartReturn: { layout: 'compact' | 'expanded'; maximized: boolean; bounds?: Electron.Rectangle } | null = null;
let chartPrefs: ChartPrefs = defaultChartPrefs;
let chartTick: ChartTick | null = null;
let chartTickSeq = 0;
let chartRevision = 0;
let tray: Tray | undefined;
let quitting = false;
let db: DatabaseSync;
let mode: Mode;
let saved: Saved;
let grantStore: WindowsGrantStore | undefined;
let savedGrant: SavedGrant | undefined;
let authorizationMessage = '';
let credentials: Credentials | undefined;
let renewing: Promise<Credentials> | undefined;
let authorizing = false;
let connection: Connection = { phase: 'idle', message: '尚未连接富途' };
let quotes: Record<string, Quote> = {};
let series: ViewState['series'] = {};
let subscriptions: Record<string, string> = {};
let groupsPageVisible = false;
const groupSnapshotAt = new Map<string, number>();
const groupSnapshotInterval = 15_000;
let groupSnapshotPending = false;
const quotePolling = new QuotePolling();
let snapshotPending = false;
let sessionDate = '';
let tradingDay: boolean | null = null;
let calendarLoadingDate = '';
let calendarRetryAfter = 0;
let publishTimer: ReturnType<typeof setTimeout> | undefined;
function load<T>(key: string, fallback: T): T {
  const record = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return typeof record?.value === 'string' ? JSON.parse(record.value) as T : fallback;
}

function put(key: string, value: unknown) {
  db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

function save() { put(mode, saved); }

let profits: ViewState['profits'] = {};
let profitError = false;
let nextCloseQuery = 0;

function loadProfits() {
  profits = {};
  profitError = false;
  nextCloseQuery = 0;
  for (const row of db.prepare('SELECT value FROM settings WHERE key GLOB ?').all('profit-' + mode + '-*')) {
    try {
      const entry: DailyProfit = JSON.parse(String(row.value));
      if (entry && Number.isFinite(entry.daily) && Array.isArray(entry.items)) profits[entry.day] = entry;
    } catch { profitError = true; }
  }
}

function recordProfit(changed = false) {
  if (!saved || (!saved.positions.length && !changed)) return;
  const now = Date.now();
  const day = chinaClock(now).date;
  const old = profits[day];
  const next = mode === 'live' && sessionDate === day && tradingDay === false
    ? null : dailyProfit(saved.positions, quotes, now, mode === 'live');
  const key = 'profit-' + mode + '-' + day;
  try {
    if (!next) {
      // 重启后报价尚未到齐时保留上次有效值，主动改仓则作废旧组合。
      if (changed && old) {
        db.prepare('DELETE FROM settings WHERE key = ?').run(key);
        delete profits[day];
      }
      return;
    }
    if (!changed && old && (old.closed && !next.closed || old.at > next.at)) return;
    if (!changed && old && old.at === next.at && old.closed === next.closed &&
        old.daily === next.daily && old.pct === next.pct &&
        old.items.length === next.items.length && next.items.every((item, i) =>
          item.symbol === old.items[i].symbol && item.daily === old.items[i].daily)) return;
    for (const item of next.items) item.name ||= saved.stocks.find(s => s.symbol === item.symbol)?.name || item.symbol;
    put(key, next);
    profits[day] = next;
  } catch { profitError = true; }
}

// 快照轮询在收盘时停止，为仍然只有盘中价的持仓补查收盘报价。
async function refreshClosingQuotes() {
  const now = Date.now();
  const today = chinaClock(now);
  if (today.weekend || today.minute < 900 || now < nextCloseQuery || snapshotPending ||
      connection.phase !== 'connected' || !quotePolling.ready(now) ||
      (today.date === sessionDate && tradingDay === false)) return;
  const due = heldSymbols().filter(symbol => {
    const q = quotes[symbol];
    return !q || chinaClock(q.at).date !== today.date || chinaClock(q.at).minute < 900;
  });
  if (!due.length) return;
  nextCloseQuery = now + (today.minute < 905 ? 30000 : 1800000);
  snapshotPending = true;
  try { await backfill(due.slice(0, 400)); }
  finally { snapshotPending = false; }
}

function session() {
  const now = Date.now();
  return mode === 'demo'
    ? { label: '模拟交易时段', active: true }
    : sessionStatus(now, chinaClock(now).date === sessionDate ? tradingDay : null);
}

function snapshot(): ViewState {
  const market = session();
  const detailSymbol = detailService.symbol;
  return {
    layout, mode, authorized: !!savedGrant, authorizationMessage, connection, session: market.label, activeSession: market.active,
    positions: saved.positions, positionPrefs: saved.positionPrefs, hidePositions: saved.hidePositions,
    stocks: saved.stocks, groups: saved.groups, sorts: saved.sorts, profits, profitError, quotes, subscriptions, series,
    detail: detailSymbol
      ? (mode === 'demo' ? demoDetailView(detailSymbol, detailService.currentTab, quotes[detailSymbol]) : detailService.view())
      : null,
    chartPrefs, chartTick, chartRevision, pushTest: pushProbe.result,
  };
}

function publish() {
  if (publishTimer) return;
  publishTimer = setTimeout(() => {
    publishTimer = undefined;
    if (window && !window.isDestroyed()) window.webContents.send('monitor:update', snapshot());
  }, 120);
}

function acceptQuote(quote: Quote, push: boolean) {
  const stock = saved.stocks.find(({ symbol }) => symbol === quote.symbol);
  if (!stock) return;
  const existing = quotes[quote.symbol];
  if (existing && quote.at < existing.at) return;
  if (existing && !push && quote.at === existing.at
      && (existing.snapshot || subscriptions[quote.symbol] !== quotePermissionDenied)) return;
  quotes[quote.symbol] = quote;
  let points = series[quote.symbol] ?? [];
  if (existing && chinaClock(quote.at).date !== chinaClock(existing.at).date) points = [];
  const point = { t: quote.at, p: quote.price };
  if (points.at(-1)?.t === quote.at) series[quote.symbol] = [...points.slice(0, -1), point];
  else if (points.at(-1)?.p !== quote.price) series[quote.symbol] = [...points.slice(-119), point];
  // 形成中 K 线只随真实有效报价推进；快照报价仅更新累计量基准，不产生增量。
  const viewing = klines.viewingQuery;
  if (viewing && quote.symbol === viewing.symbol) {
    const tracker = trackerFor(quote.symbol);
    tracker.apply(quote);
    if (!quote.snapshot) {
      const bar = tracker.update(viewing.period, quote);
      if (bar) chartTick = { symbol: quote.symbol, period: viewing.period, adjustment: viewing.adjustment, forming: bar, seq: ++chartTickSeq };
    }
  }
  publish();
}

async function storeCredentials(value: Credentials) {
  const grant = parseSavedGrant(value);
  if (grantStore) await grantStore.save(grant);
  else {
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value));
    put('credentials', encrypted.toString('base64'));
  }
  savedGrant = grant;
  credentials = value;
  authorizationMessage = '';
  // 详情与K线缓存按授权会话隔离，重新授权后旧缓存全部作废。
  detailService.reset();
  klines.reset();
  formingBySymbol.clear();
  chartTick = null;
  chartRevision++;
}

async function restoreAuthorization() {
  try {
    savedGrant = await grantStore?.load();
    if (savedGrant) return;
    const encrypted = load<string>('credentials', '');
    if (!encrypted) return;
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'));
    const legacy = JSON.parse(result);
    const grant = parseSavedGrant(legacy);
    savedGrant = grantStore ? await grantStore.save(grant, true) : grant;
    if (savedGrant.clientId === grant.clientId && savedGrant.refreshToken === grant.refreshToken &&
        typeof legacy.accessToken === 'string' && Number.isFinite(legacy.expiresAt)) {
      credentials = { ...grant, accessToken: legacy.accessToken, expiresAt: legacy.expiresAt };
    }
  } catch (error) {
    authorizationMessage = error instanceof Error && error.message.startsWith('本地富途')
      ? error.message
      : '未能恢复本地富途授权，请重新授权。';
  }
}

async function getToken(force = false) {
  if (!force && credentials && credentials.expiresAt - Date.now() > 90_000) return credentials.accessToken;
  if (!renewing) {
    renewing = (async () => {
      const latest = grantStore ? await grantStore.load() : savedGrant;
      if (!latest) throw new Error('请重新连接富途。');
      const value = await refreshCredentials(latest);
      savedGrant = latest;
      credentials = value;
      return value;
    })().finally(() => { renewing = undefined; });
  }
  return (await renewing).accessToken;
}

async function getFutu(path: string, params: Record<string, string>, codeList?: string[]) {
  const target = new URL('https://webapi.futunn.com/api/v1.0/quote/' + path);
  target.search = new URLSearchParams(params).toString();
  const response = await fetch(target, {
    method: codeList ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + await getToken(), 'Content-Type': 'application/json' },
    body: codeList ? JSON.stringify({ code_list: codeList }) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  if (path === 'stock-quote') return quotePolling.read(response);
  if (!response.ok) throw new Error('行情查询失败');
  const result = object(await response.json());
  if (result.ret_code !== 0) throw new Error('行情查询失败');
  return object(result.data);
}

async function loadCalendar() {
  if (mode !== 'live' || !savedGrant || connection.phase !== 'connected') return;
  const today = chinaClock(Date.now());
  if (today.weekend || today.date === sessionDate || today.date === calendarLoadingDate || Date.now() < calendarRetryAfter) return;
  calendarLoadingDate = today.date;
  try {
    const first = await getFutu('trading-days', { market: 'SH', start: today.date, end: today.date });
    if (!Array.isArray(first.trading_days)) throw new Error('交易日历返回无效');
    sessionDate = today.date;
    tradingDay = first.trading_days.some((entry) => object(entry).time === today.date);
    publish();
  } catch {
    calendarRetryAfter = Date.now() + 60_000;
  } finally {
    calendarLoadingDate = '';
  }
}

// 详情页只读请求：与 getFutu 不同，这里保留状态码与限流提示供 detail.ts 做安全分类。
async function detailRequest(path: string, params: Record<string, string>, codeList?: string[]) {
  const target = new URL('https://webapi.futunn.com/api/v1.0/quote/' + path);
  target.search = new URLSearchParams(params).toString();
  const response = await fetch(target, {
    method: codeList ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + await getToken(), 'Content-Type': 'application/json' },
    body: codeList ? JSON.stringify({ code_list: codeList }) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('retry-after'));
    throw httpFailure(response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
  }
  return response.json();
}

const detailService = new DetailService({
  request: detailRequest,
  now: Date.now,
  today: () => chinaClock(Date.now()).date,
  todayClosed: () => mode === 'live' && tradingDay === true && session().label === '已收盘',
  changed: () => publish(),
});

// 形成中 K 线：按股票隔离、只随真实有效报价推进。
const formingBySymbol = new Map<string, FormingTracker>();
function trackerFor(symbol: string): FormingTracker {
  let tracker = formingBySymbol.get(symbol);
  if (!tracker) {
    tracker = new FormingTracker();
    formingBySymbol.set(symbol, tracker);
  }
  return tracker;
}
const klines = new KlineService({
  request: detailRequest,
  now: Date.now,
  today: () => chinaClock(Date.now()).date,
  todayClosed: () => mode === 'live' && tradingDay === true && session().label === '已收盘',
  changed: background => {
    if (background) chartRevision++;
    publish();
  },
  // 官方当前价校准形成中 K 线：只影响图表。
  onCurrentBar: (symbol, price, time) => {
    const viewing = klines.viewingQuery;
    if (!viewing || viewing.symbol !== symbol || viewing.adjustment === 'backward') return;
    const bar = trackerFor(symbol).calibratePrice(viewing.period, { at: time, price, volume: null });
    if (bar) {
      chartTick = { symbol, period: viewing.period, adjustment: viewing.adjustment, forming: bar, seq: ++chartTickSeq };
      publish();
    }
  },
});

const pushProbe = new PushProbe({ token: getToken, changed: publish, now: Date.now });

const feed = new FutuFeed({
  token: getToken,
  status: (value) => {
    connection = value;
    if (value.phase === 'connected') void loadCalendar();
    publish();
  },
  quote: (frame) => {
    if (mode !== 'live' || typeof frame.symbol !== 'string') return;
    const quote = parseQuote(frame, Date.now(), quotes[frame.symbol]);
    if (quote) acceptQuote(quote, true);
  },
  subscriptions: (value) => {
    subscriptions = value;
    quotePolling.sync(value);
    void refreshDeniedQuotes();
    publish();
  },
  subscribed: (symbols) => { void backfill(symbols); },
});

async function backfill(symbols: string[], fallback = false): Promise<boolean> {
  if (!symbols.length) return true;
  if (!quotePolling.ready(Date.now())) return false;
  const group = saved;
  try {
    const data = await getFutu('stock-quote', {}, symbols);
    if (mode !== 'live' || saved !== group || !Array.isArray(data.quote_list)) return false;
    let namesUpdated = false;
    for (const row of data.quote_list) {
      const record = object(row);
      if (typeof record.code !== 'string' || !symbols.includes(record.code)) continue;
      if (fallback && subscriptions[record.code] !== quotePermissionDenied) continue;
      const stock = saved.stocks.find(({ symbol }) => symbol === record.code);
      if (stock && !stock.name && typeof record.sc_name === 'string' && record.sc_name) {
        stock.name = record.sc_name.slice(0, 40);
        namesUpdated = true;
      }
      const quote = parseQuote({ type: 'QUOTE', symbol: record.code, data: { ...record, data_time_ms: record.data_time } }, Date.now());
      if (quote) acceptQuote({ ...quote, snapshot: true }, false);
    }
    if (namesUpdated) { save(); publish(); }
    return true;
  } catch { return false; }
}

async function refreshDeniedQuotes() {
  if (mode !== 'live' || connection.phase !== 'connected' || snapshotPending) return;
  const now = Date.now();
  const symbols = quotePolling.take(subscriptions, session().active, now);
  if (!symbols.length) return;
  const group = saved;
  snapshotPending = true;
  try {
    const succeeded = await backfill(symbols, true);
    if (!succeeded && saved === group) quotePolling.failed(symbols, now, Date.now());
  } finally {
    snapshotPending = false;
  }
}

// 分组页可见时，为仅存在于分组的股票按需查询快照；离开页面即停止额外刷新。已订阅的股票直接复用现有行情。
async function refreshGroupQuotes() {
  if (mode !== 'live' || connection.phase !== 'connected' || !groupsPageVisible || groupSnapshotPending) return;
  if (!window || window.isDestroyed() || !window.isVisible()) return;
  const subscribed = new Set(subscriptionTargets());
  const needed = [...new Set(saved.groups.flatMap(({ symbols }) => symbols))].filter((symbol) => !subscribed.has(symbol));
  const now = Date.now();
  if (!quotePolling.ready(now)) return;
  const due = needed.filter((symbol) => (groupSnapshotAt.get(symbol) ?? 0) <= now).slice(0, 400);
  if (!due.length) return;
  for (const symbol of due) groupSnapshotAt.set(symbol, now + groupSnapshotInterval);
  const group = saved;
  groupSnapshotPending = true;
  try {
    const succeeded = await backfill(due);
    if (!succeeded && saved === group) {
      for (const symbol of due) {
        if (groupSnapshotAt.get(symbol) === now + groupSnapshotInterval) groupSnapshotAt.set(symbol, Date.now() + 60_000);
      }
    }
  } finally {
    groupSnapshotPending = false;
  }
}

let step = 0;
function simulate(onlySymbol?: string) {
  if (mode !== 'demo') return;
  step++;
  const at = Date.now();
  for (const [index, stock] of saved.stocks.entries()) {
    if (onlySymbol && stock.symbol !== onlySymbol) continue;
    const base = sample.find(({ symbol }) => symbol === stock.symbol);
    const digits = priceDigits(stock.symbol);
    const reference = base?.price ?? (digits === 3 ? 3 + index * 0.1 : 38 + index * 7);
    const previous = quotes[stock.symbol];
    const price = Number((reference + (Math.sin(step / 4 + index) + Math.sin(step / 8)) * reference * 0.0018).toFixed(digits));
    acceptQuote({
      symbol: stock.symbol, price, prevClose: base?.close ?? reference * 0.99,
      open: previous?.open ?? reference * 0.996, high: Math.max(previous?.high ?? reference, price),
      low: Math.min(previous?.low ?? reference, price), volume: (previous?.volume ?? (index + 1) * 1_750_000) + 1800,
      at, receivedAt: at, suspended: false,
    }, true);
  }
}

// 旧版存储没有分组、排序与 pinned 字段：补默认值且不清空数据，已有自选全部视为已关注。
function migrate(raw: Saved): Saved {
  return {
    stocks: (raw.stocks ?? []).map(({ symbol, name, pinned }) => ({ symbol, name, pinned: pinned !== false })),
    positions: raw.positions ?? [],
    positionPrefs: raw.positionPrefs ?? empty.positionPrefs,
    hidePositions: raw.hidePositions === true,
    rules: raw.rules ?? [],
    alerts: raw.alerts ?? [],
    groups: raw.groups ?? [],
    sorts: { ...defaultSorts, ...(raw.sorts ?? {}) },
  };
}

function heldSymbols() {
  return saved.positions.filter(book => quantityOf(book) > 0).map(book => book.symbol);
}

// 有持仓的股票自动订阅，清仓后仅保留流水和其他独立引用。
function subscriptionTargets(): string[] {
  return [...new Set([
    ...saved.stocks.filter(({ pinned }) => pinned).map(({ symbol }) => symbol),
    ...heldSymbols(),
  ])];
}

// 清理没有自选、分组、持仓引用的股票。
function gcStocks(commit = false) {
  const grouped = new Set(saved.groups.flatMap(({ symbols }) => symbols));
  const monitored = new Set(subscriptionTargets());
  const removed = saved.stocks
    .filter(({ symbol, pinned }) => !pinned && !grouped.has(symbol) && !monitored.has(symbol))
    .map(({ symbol }) => symbol);
  if (removed.length) saved.stocks = saved.stocks.filter(({ symbol }) => !removed.includes(symbol));
  if (commit) save();
  for (const symbol of removed) {
    delete quotes[symbol];
    delete series[symbol];
    groupSnapshotAt.delete(symbol);
    formingBySymbol.delete(symbol);
    detailService.forget(symbol);
  }
}

function setMode(next: Mode) {
  recordProfit();
  pushProbe.clear();
  feed.stop();
  mode = next;
  put('mode', mode);
  loadProfits();
  saved = migrate(load(mode, mode === 'demo' ? defaultDemo : structuredClone(empty)));
  quotes = {};
  series = {};
  subscriptions = {};
  detailService.reset();
  klines.reset();
  formingBySymbol.clear();
  chartTick = null;
  if (mode === 'demo') {
    connection = { phase: 'demo', message: '正在播放模拟行情' };
    for (let index = 0; index < 26; index++) simulate();
  } else {
    connection = authorizationMessage ? { phase: 'error', message: authorizationMessage } : { phase: 'idle', message: '尚未连接富途' };
    feed.setSymbols(subscriptionTargets());
    if (savedGrant && !authorizing) feed.start();
  }
  publish();
}

function requireStock(symbol: string): Stock {
  const stock = saved.stocks.find((item) => item.symbol === symbol);
  if (!stock) throw new Error('请先添加股票到自选。');
  return stock;
}

function requireGroup(id: string): Group {
  const group = saved.groups.find((item) => item.id === id);
  if (!group) throw new Error('分组不存在或已被删除。');
  return group;
}

function requireGroupName(name: string): string {
  const value = name.trim().slice(0, 24);
  if (!value) throw new Error('请输入分组名称。');
  return value;
}

function clampBounds(bounds: Electron.Rectangle): Electron.Rectangle {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width, height,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  };
}

function placeWindow(width: number, height: number, minWidth: number, minHeight: number, reference: Electron.Rectangle) {
  const area = screen.getDisplayMatching(reference).workArea;
  const finalWidth = Math.min(width, area.width);
  const finalHeight = Math.min(height, area.height);
  window!.setMinimumSize(Math.min(finalWidth, minWidth), Math.min(finalHeight, minHeight));
  window!.setBounds({
    width: finalWidth, height: finalHeight,
    x: Math.max(area.x, Math.min(Math.round(reference.x + (reference.width - finalWidth) / 2), area.x + area.width - finalWidth)),
    y: Math.max(area.y, Math.min(Math.round(reference.y + (reference.height - finalHeight) / 2), area.y + area.height - finalHeight)),
  });
}

function setWindowLayout(next: WindowLayout) {
  if (!window || next === layout) return;
  if (!['compact', 'expanded', 'chart'].includes(next)) throw new Error('无法识别窗口模式。');
  const wasMaximized = window.isMaximized();
  if (wasMaximized) window.unmaximize();
  if (next === 'chart') {
    // 进入大图：记住来源布局、窗口坐标与最大化状态，退出时完整还原。
    const source = layout === 'chart' ? chartReturn?.layout ?? 'compact' : layout;
    if (layout !== 'chart') {
      chartReturn = {
        layout: source === 'expanded' ? 'expanded' : 'compact',
        maximized: wasMaximized,
        bounds: source === 'compact' ? compactBounds ?? window.getNormalBounds() : expandedBounds ?? window.getNormalBounds(),
      };
    }
    placeWindow(960, 680, 640, 460, chartReturn?.bounds ?? window.getNormalBounds());
  } else if (layout === 'chart') {
    // 从大图返回：还原来源布局；小窗优先还原精确位置，放大模式还原尺寸并按需最大化。
    const restore = chartReturn;
    chartReturn = null;
    if (restore?.layout === 'expanded') {
      placeWindow(1080, 700, 690, 420, restore.bounds ?? window.getNormalBounds());
      if (restore.maximized) window.maximize();
    } else {
      window.setMinimumSize(compactSize.minWidth, compactSize.minHeight);
      const reference = restore?.bounds ?? compactBounds ?? window.getNormalBounds();
      window.setBounds(clampBounds({
        width: Math.max(reference.width, compactSize.minWidth),
        height: Math.max(reference.height, compactSize.minHeight),
        x: reference.x, y: reference.y,
      }));
    }
  } else {
    const current = window.getNormalBounds();
    if (next === 'expanded') {
      compactBounds = current;
      expandedBounds = current;
      placeWindow(1080, 700, 690, 420, current);
    } else {
      const reference = compactBounds ?? current;
      window.setMinimumSize(compactSize.minWidth, compactSize.minHeight);
      window.setBounds(clampBounds({
        width: Math.max(reference.width, compactSize.minWidth),
        height: Math.max(reference.height, compactSize.minHeight),
        x: reference.x, y: reference.y,
      }));
    }
  }
  layout = next;
  window.webContents.send('monitor:update', snapshot());
}

async function command(input: Command) {
  switch (input.type) {
    case 'start-push-test':
      if (mode !== 'live' || !savedGrant || authorizing) return { error: '请先完成富途授权并切到实时行情。' };
      pushProbe.start();
      return;
    case 'clear-push-test':
      pushProbe.clear();
      return;
    case 'quote-diagnostics': {
      if (mode !== 'live' || !savedGrant || authorizing) return { error: '请先完成富途授权并切到实时行情。' };
      const grant = savedGrant;
      const diagnostics = await queryDiagnostics(detailRequest);
      if (mode !== 'live' || authorizing || savedGrant?.refreshToken !== grant.refreshToken) {
        return { error: '授权或行情模式已变化，请重新查询。' };
      }
      return { diagnostics };
    }
    case 'window-layout':
      setWindowLayout(input.layout);
      return;
    case 'close-window':
      window?.close();
      return;
    case 'notification-shortcut': {
      if (process.platform !== 'win32') throw new Error('此设置仅适用于 Windows。');
      const programs = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
      mkdirSync(programs, { recursive: true });
      const shortcutName = displayName + '.lnk';
      const written = shell.writeShortcutLink(join(programs, shortcutName), 'create', {
        target: process.execPath,
        cwd: app.isPackaged ? dirname(process.execPath) : app.getAppPath(),
        icon: app.isPackaged ? process.execPath : join(__dirname, 'icon.ico'),
        iconIndex: 0,
        args: app.isPackaged ? '' : '"' + app.getAppPath() + '"' + (development ? ' --ashare-monitor-dev' : ''),
        description: displayName,
        appUserModelId: appId,
        toastActivatorClsid: toastClsid,
      });
      if (!written) throw new Error('无法创建 Windows 开始菜单快捷方式。');
      return;
    }
    case 'mode':
      if (input.mode !== 'demo' && input.mode !== 'live') throw new Error('无法识别行情模式。');
      if (input.mode !== mode) setMode(input.mode);
      return;
    case 'authorize': {
      if (authorizing) throw new Error('请在浏览器中完成正在进行的富途授权。');
      if (!grantStore && !await safeStorage.isAsyncEncryptionAvailable()) throw new Error('系统凭据加密服务不可用。');
      pushProbe.clear();
      authorizing = true;
      if (mode !== 'live') setMode('live');
      feed.stop();
      connection = { phase: 'authorizing', message: '请在浏览器中登录富途并授权行情读取' };
      publish();
      try {
        const clientId = savedGrant?.clientId ?? load<string | undefined>('clientId', undefined);
        const value = await authorizeFutu(clientId, (id) => put('clientId', id));
        if (renewing) await renewing.catch(() => {});
        await storeCredentials(value);
        if (mode === 'live') feed.start();
      } catch (error) {
        if (mode === 'live') connection = { phase: 'error', message: error instanceof Error ? error.message : '富途授权失败' };
        throw error;
      } finally {
        authorizing = false;
        publish();
      }
      return;
    }
    case 'reconnect':
      pushProbe.clear();
      if (mode === 'live' && savedGrant && !authorizing) feed.start();
      return;
    case 'position-prefs': {
      const prefs = input.prefs;
      if (input.mode !== mode || typeof prefs?.daily !== 'boolean' ||
        (prefs.sort !== null && (!positionFields.includes(prefs.sort?.key) || typeof prefs.sort?.desc !== 'boolean'))) {
        throw new Error('无法识别持仓排序。');
      }
      const clean = { daily: prefs.daily, sort: prefs.sort && { key: prefs.sort.key, desc: prefs.sort.desc } };
      put(mode, { ...saved, positionPrefs: clean });
      saved.positionPrefs = clean;
      publish();
      return;
    }
    case 'position-privacy':
      if (input.mode !== mode || typeof input.hidden !== 'boolean') throw new Error('请重新打开持仓页面。');
      put(mode, { ...saved, hidePositions: input.hidden });
      saved.hidePositions = input.hidden;
      publish();
      return;
    case 'position': {
      if (input.mode !== mode || typeof input.symbol !== 'string') throw new Error('请重新打开持仓页面。');
      const symbol = normalizeSymbol(input.symbol);
      const positions = changeBooks(saved.positions, input, Date.now(), randomUUID(), quotes[symbol]);
      const book = positions.find(item => item.symbol === symbol);
      const stocks = saved.stocks.map(stock => ({ ...stock }));
      const stock = stocks.find(item => item.symbol === symbol);
      if (book && quantityOf(book)) {
        book.name ||= stock?.name || sample.find(item => item.symbol === symbol)?.name || '';
        if (!stock) stocks.push({ symbol, name: book.name, pinned: false });
        else if (!stock.name) stock.name = book.name;
      }
      const before = saved;
      const editId = input.action === 'record' ? input.editId : undefined;
      const old = before.positions.find(b => b.symbol === symbol)?.trades.find(t => t.id === editId);
      const next = book?.trades.find(t => t.id === editId);
      const archived = old && profits[old.day];
      const corrected = archived && old && next ? adjustProfitFee(archived, symbol, old, next) : undefined;
      saved = { ...before, positions, stocks };
      try {
        db.exec('BEGIN IMMEDIATE');
        if (corrected && corrected !== archived) put('profit-' + mode + '-' + corrected.day, corrected);
        gcStocks(true);
        db.exec('COMMIT');
        if (corrected) profits[corrected.day] = corrected;
      } catch {
        if (db.isTransaction) db.exec('ROLLBACK');
        saved = before;
        throw new Error('持仓保存失败，请检查本地存储。');
      }
      const feeOnly = old && next && old.kind === next.kind && old.quantity === next.quantity && old.price === next.price;
      recordProfit(!feeOnly && (!old || old.day === chinaClock(Date.now()).date || old.quantity !== next?.quantity));
      if (mode === 'demo' && book && !stock && quantityOf(book)) simulate(symbol);
      if (mode === 'live') feed.setSymbols(subscriptionTargets());
      publish();
      return;
    }
    case 'add': {
      const symbol = normalizeSymbol(input.symbol);
      const existing = saved.stocks.find((stock) => stock.symbol === symbol);
      if (existing?.pinned) throw new Error('这只股票已在自选中。');
      if (existing) {
        // 取消关注过的股票重新加入首页自选，移到自选末尾保持顺序可预期。
        saved.stocks = saved.stocks.filter((stock) => stock.symbol !== symbol);
        saved.stocks.push({ ...existing, pinned: true });
      } else {
        const name = input.name.trim().slice(0, 40) || sample.find((stock) => stock.symbol === symbol)?.name || '';
        saved.stocks.push({ symbol, name, pinned: true });
      }
      if (mode === 'demo') simulate();
      break;
    }
    case 'remove': {
      const stock = requireStock(input.symbol);
      stock.pinned = false;
      // 取消首页关注保留分组和持仓。
      gcStocks();
      break;
    }
    case 'detail-target': {
      if (input.tab !== 'overview' && input.tab !== 'technical') throw new Error('无法识别详情子页。');
      if (input.symbol === null) {
        detailService.setTarget(null, input.tab);
        // 离开图表后停止当前 K 线轮询与校准。
        klines.setViewing(null);
        chartTick = null;
        publish();
        return;
      }
      const symbol = normalizeSymbol(input.symbol);
      requireStock(symbol);
      if (klines.viewingQuery && klines.viewingQuery.symbol !== symbol) {
        klines.setViewing(null);
        chartTick = null;
      }
      detailService.setTarget(symbol, input.tab);
      // 实盘模式立即按当前可见性补一次调度，避免等待下个周期；模拟模式绝不请求富途。
      if (mode === 'live') {
        detailService.tick({ visible: !!window && !window.isDestroyed() && window.isVisible(), trading: session().active });
      }
      publish();
      return;
    }
    case 'detail-refresh': {
      if (mode === 'demo') return;
      const message = detailService.refresh();
      if (message) throw new Error(message);
      publish();
      return;
    }
    case 'detail-chart': {
      if (input.resource !== 'intraday' && input.resource !== 'kline') throw new Error('无法识别图表数据。');
      if (mode === 'demo') return input.resource === 'intraday' ? { intraday: null } : { kline: null };
      return input.resource === 'intraday' ? { intraday: detailService.payload('intraday') } : { kline: detailService.payload('kline') };
    }
    case 'kline-data': {
      const query = input.query;
      if (!/^(SH|SZ)\.\d{6}$/.test(query.symbol) || !isChartPeriod(query.period) || !isAdjustment(query.adjustment) ||
          !Number.isFinite(query.count) || query.count < 20 || query.count > 3000 ||
          (query.before !== undefined && (!Number.isFinite(query.before) || query.before <= 0))) {
        throw new Error('无法识别图表查询。');
      }
      // 渲染层只允许请求白名单内的股票、周期与复权，禁止携带接口名或任意参数。
      if (!saved.stocks.some((stock) => stock.symbol === query.symbol)) throw new Error('请先添加股票到自选。');
      if (query.period === 'intraday') throw new Error('分时数据使用分时接口。');
      if (mode === 'demo') {
        // 模拟模式：固定种子本地生成，绝不请求富途。
        const clock = chinaClock(Date.now());
        const prevClose = quotes[query.symbol]?.prevClose ?? 20;
        const page = demoKlinePage(query.symbol, query.period, query.adjustment, clock.date, false, prevClose, query.count, query.before);
        const label = query.adjustment === 'none' ? '不复权' : query.adjustment === 'forward' ? '前复权' : '后复权';
        if (query.before === undefined) klines.setViewing(query);
        return {
          klinePage: {
            query, bars: page.bars, hasMore: page.hasMore, asOf: Date.now(),
            note: label + ' · 模拟行情', status: 'ready',
          },
        };
      }
      if (query.before === undefined) klines.setViewing(query);
      return { klinePage: await klines.page(query, session().active) };
    }
    case 'chart-prefs': {
      const nextPrefs = normalizeChartPrefs({ ...chartPrefs, ...input.patch });
      if (nextPrefs.period !== chartPrefs.period || nextPrefs.adjustment !== chartPrefs.adjustment) {
        klines.setViewing(null);
        chartTick = null;
      }
      chartPrefs = nextPrefs;
      put('chart-prefs', chartPrefs);
      publish();
      return;
    }
    case 'groups-view':
      groupsPageVisible = input.visible === true;
      return;
    case 'watch-order': {
      const pinned = saved.stocks.filter(({ pinned }) => pinned);
      const unique = new Set(input.symbols);
      if (input.symbols.length !== pinned.length || pinned.some(({ symbol }) => !unique.has(symbol))) {
        throw new Error('自选顺序无效，请重试。');
      }
      const bySymbol = new Map(saved.stocks.map((stock) => [stock.symbol, stock]));
      const unpinned = saved.stocks.filter(({ pinned }) => !pinned);
      saved.stocks = input.symbols
        .map((symbol) => bySymbol.get(symbol))
        .filter((stock): stock is Stock => !!stock)
        .concat(unpinned);
      break;
    }
    case 'sort-mode': {
      if (!validSort(input.page, input.mode)) {
        throw new Error('无法识别排序方式。');
      }
      if (input.page === 'watch') saved.sorts.watch = input.mode;
      else saved.sorts[input.page] = input.mode;
      break;
    }
    case 'group-add': {
      const name = requireGroupName(input.name);
      if (saved.groups.some((group) => group.name === name)) throw new Error('已有同名分组。');
      saved.groups.push({ id: randomUUID(), name, symbols: [], collapsed: true });
      break;
    }
    case 'group-rename': {
      const group = requireGroup(input.id);
      const name = requireGroupName(input.name);
      if (saved.groups.some((item) => item.id !== group.id && item.name === name)) throw new Error('已有同名分组。');
      group.name = name;
      break;
    }
    case 'group-delete':
      // 只删除分组本身：成员的首页关注、其他分组归属都不受影响。
      saved.groups = saved.groups.filter(({ id }) => id !== input.id);
      gcStocks();
      break;
    case 'group-collapsed':
      requireGroup(input.id).collapsed = input.collapsed === true;
      break;
    case 'groups-collapse':
      for (const group of saved.groups) group.collapsed = input.collapsed === true;
      break;
    case 'group-order': {
      const byId = new Map(saved.groups.map((group) => [group.id, group]));
      if (input.ids.length !== saved.groups.length || saved.groups.some(({ id }) => !byId.has(id))) {
        throw new Error('分组顺序无效，请重试。');
      }
      saved.groups = input.ids.map((id) => byId.get(id)).filter((group): group is Group => !!group);
      break;
    }
    case 'group-move': {
      const source = input.from ? requireGroup(input.from) : null;
      const target = requireGroup(input.to);
      requireStock(input.symbol);
      moveMember(source, target, input.symbol, input.before);
      break;
    }
    case 'group-add-stock': {
      const group = requireGroup(input.id);
      const symbol = normalizeSymbol(input.symbol);
      if (group.symbols.includes(symbol)) throw new Error('这只股票已在此分组中。');
      if (!saved.stocks.some((stock) => stock.symbol === symbol)) {
        const name = input.name.trim().slice(0, 40) || sample.find((stock) => stock.symbol === symbol)?.name || '';
        saved.stocks.push({ symbol, name, pinned: false });
      }
      group.symbols.push(symbol);
      break;
    }
    case 'group-remove-stock': {
      const group = requireGroup(input.id);
      if (!group.symbols.includes(input.symbol)) throw new Error('这只股票不在此分组中。');
      group.symbols = group.symbols.filter((symbol) => symbol !== input.symbol);
      gcStocks();
      break;
    }
    default: throw new Error('无法识别此操作。');
  }
  save();
  // 更新首页自选、持仓的订阅集合。
  if (mode === 'live' && (['add', 'remove'] as string[]).includes(input.type)) {
    feed.setSymbols(subscriptionTargets());
  }
  publish();
}

function showWindow() {
  if (!window || window.isDestroyed()) return;
  window.show();
  if (window.isMinimized()) window.restore();
  window.focus();
}

function watchDevelopmentWindow() {
  let reload: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(__dirname, { persistent: false }, (_event, file) => {
    if (file === '.electron-quit') app.quit();
    if (file === '.electron-reload') {
      clearTimeout(reload);
      reload = setTimeout(() => {
        if (window && !window.isDestroyed()) window.webContents.reloadIgnoringCache();
      }, 50);
    }
  });
  app.once('before-quit', () => { clearTimeout(reload); watcher.close(); });
}

if (!app.requestSingleInstanceLock()) {
  if (development) console.log('[dev] 随笺已在运行。请先从托盘退出，再运行 npm run dev。');
  app.quit();
} else {
  app.setAppUserModelId(appId);
  if (process.platform === 'win32') app.setToastActivatorCLSID(toastClsid);
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; recordProfit(); pushProbe.clear(); feed.stop(); });
  void app.whenReady().then(async () => {
    db = new DatabaseSync(join(app.getPath('userData'), 'monitor.sqlite'));
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (process.platform === 'win32') {
      grantStore = new WindowsGrantStore(join(app.getPath('appData'), 'A股盯盘', 'futu-authorization.dpapi'));
    }
    await restoreAuthorization();
    chartPrefs = normalizeChartPrefs(load('chart-prefs', defaultChartPrefs));
    setMode(load<Mode>('mode', 'demo'));
    ipcMain.handle('monitor:state', (event) => {
      if (event.sender !== window?.webContents) throw new Error('窗口不可用。');
      return snapshot();
    });
    ipcMain.handle('monitor:command', async (event, input: Command) => {
      if (event.sender !== window?.webContents) return { error: '窗口不可用。' };
      try {
        // detail-chart / kline-data 等命令的返回值是图表批量数据的唯一通道，必须原样带回。
        const result = await command(input);
        return result ?? {};
      }
      catch (error) { return { error: error instanceof Error ? error.message : '操作失败。' }; }
    });
    window = new BrowserWindow({
      title: displayName,
      ...compactSize, frame: false, icon: iconPath,
      show: false, backgroundColor: '#282C34', autoHideMenuBar: true,
      webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
    });
    Menu.setApplicationMenu(null);
    window.on('page-title-updated', event => event.preventDefault());
    window.webContents.on('did-start-loading', () => pushProbe.clear());
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url === 'https://www.tradingview.com/') {
        void shell.openExternal('https://www.tradingview.com/').catch(() => {});
      }
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('hide', () => pushProbe.clear());
    window.on('close', (event) => {
      if (!quitting) { event.preventDefault(); window?.hide(); }
    });
    window.once('ready-to-show', showWindow);
    void window.loadFile(join(__dirname, 'index.html'));
    if (development) watchDevelopmentWindow();
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 20, height: 20 }));
    tray.setToolTip(displayName);
    tray.on('click', showWindow);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开随笺', click: showWindow },
      { label: '退出', click: () => app.quit() },
    ]));
    powerMonitor.on('suspend', () => { recordProfit(); pushProbe.clear(); if (mode === 'live') feed.stop(); });
    powerMonitor.on('resume', () => { if (mode === 'live' && savedGrant && !authorizing) feed.start(); });
    setInterval(() => {
      if (mode === 'demo') simulate();
      else {
        void refreshClosingQuotes();
        void loadCalendar();
        void refreshDeniedQuotes();
        void refreshGroupQuotes();
        // 隐藏到托盘时 visible 为假，详情与图表数据暂停轮询；恢复显示后按缓存时间补刷。
        const visible = !!window && !window.isDestroyed() && window.isVisible();
        detailService.tick({ visible, trading: session().active });
        klines.tick({ visible, trading: session().active });
        publish();
      }
      recordProfit();
    }, 2000);
  });
}
