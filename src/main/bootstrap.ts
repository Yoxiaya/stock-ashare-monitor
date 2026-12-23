import type { QuoteProvider } from './providers/quote-provider';
import { FutuProvider } from './providers/futu/provider';
import { heldSymbols, pruneStocks, subscriptionTargets } from './services/subscriptions';
import { app, BrowserWindow, Menu, powerMonitor, safeStorage, shell, Tray } from 'electron';

import { mkdirSync, watch } from 'node:fs';
import { dirname, join } from 'node:path';

import { chinaClock, normalizeSymbol, quotePermissionDenied, sessionStatus } from '../shared/domain';
import type { ChartTick, Command, Connection, Mode, Quote, ViewState } from '../shared/domain';
import { FormingTracker } from '../shared/kline';
import { defaultChartPrefs, normalizeChartPrefs } from '../shared/chart-prefs';
import type { ChartPrefs } from '../shared/chart-prefs';

import { parseQuote } from './providers/futu/feed';
import { DetailService, demoDetailView } from './providers/futu/detail';

import { PushProbe } from './providers/futu/push-test';
import { queryDiagnostics } from './providers/futu/permissions';
import { KlineService } from './providers/futu/kline';
import { authorizeFutu } from './providers/futu/oauth';

import { type Saved, empty, defaultDemo, migrate } from './database/profile';
import { openSettings, readSetting, writeSetting } from './database/settings';
import { profits, profitError, loadProfits, archiveProfit } from './services/profit';
import { grantStore, savedGrant, authorizationMessage, getToken, restoreAuthorization, storeCredentials } from './services/auth';
import { detailRequest, quotePolling } from './services/market-client';
import { compactSize, layout, setWindowLayout } from './window/layout';
import { registerIpc } from './ipc/register';
import { requireStock, updateWatchlist } from './ipc/watchlist';
import { queryKline } from './ipc/chart';
import { updatePreferences, updatePortfolio } from './ipc/portfolio';
import { createTray } from './window/tray';
import { simulateQuotes } from './providers/mock-feed';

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

let window: BrowserWindow | undefined;

let chartPrefs: ChartPrefs = defaultChartPrefs;
let chartTick: ChartTick | null = null;
let chartTickSeq = 0;
let chartRevision = 0;
let tray: Tray | undefined;
let quitting = false;

let mode: Mode;
let saved: Saved;

let authorizing = false;
let connection: Connection = { phase: 'idle', message: '尚未连接富途' };
let quotes: Record<string, Quote> = {};
let series: ViewState['series'] = {};
let subscriptions: Record<string, string> = {};
let groupsPageVisible = false;
const groupSnapshotAt = new Map<string, number>();
const groupSnapshotInterval = 15_000;
let groupSnapshotPending = false;

let snapshotPending = false;
let sessionDate = '';
let tradingDay: boolean | null = null;
let calendarLoadingDate = '';
let calendarRetryAfter = 0;
let publishTimer: ReturnType<typeof setTimeout> | undefined;

function saveProfile() { writeSetting(mode, saved); }

let nextCloseQuery = 0;

function recordProfit(changed = false) { archiveProfit(saved, mode, quotes, sessionDate, tradingDay, changed); }
// 快照轮询在收盘时停止，为仍然只有盘中价的持仓补查收盘报价。
async function refreshClosingQuotes() {
  const now = Date.now();
  const today = chinaClock(now);
  if (today.weekend || today.minute < 900 || now < nextCloseQuery || snapshotPending ||
      connection.phase !== 'connected' || !quotePolling.ready(now) ||
      (today.date === sessionDate && tradingDay === false)) return;
  const due = heldSymbols(saved).filter(symbol => {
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

function resetChartSession() {
  // 详情与K线缓存按授权会话隔离，重新授权后旧缓存全部作废。
  detailService.reset();
  klines.reset();
  formingBySymbol.clear();
  chartTick = null;
  chartRevision++;
}

async function loadCalendar() {
  if (mode !== 'live' || !savedGrant || connection.phase !== 'connected') return;
  const today = chinaClock(Date.now());
  if (today.weekend || today.date === sessionDate || today.date === calendarLoadingDate || Date.now() < calendarRetryAfter) return;
  calendarLoadingDate = today.date;
  try {
    tradingDay = await feed.isTradingDay(today.date);
    sessionDate = today.date;
    publish();
  } catch {
    calendarRetryAfter = Date.now() + 60_000;
  } finally {
    calendarLoadingDate = '';
  }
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

const feed: QuoteProvider = new FutuProvider({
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
    const snapshots = await feed.getSnapshots(symbols);
    if (mode !== 'live' || saved !== group) return false;
    let namesUpdated = false;
    for (const {symbol, name, quote} of snapshots) {
      if (fallback && subscriptions[symbol] !== quotePermissionDenied) continue;
      const stock = saved.stocks.find(item => item.symbol === symbol);
      if (stock && !stock.name && name) {
        stock.name = name;
        namesUpdated = true;
      }
      if (quote) acceptQuote(quote, false);
    }
    if (namesUpdated) { saveProfile(); publish(); }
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
  const subscribed = new Set(subscriptionTargets(saved));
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

function simulate(onlySymbol?: string) { if (mode === 'demo') simulateQuotes(saved.stocks, quotes, acceptQuote, onlySymbol); }

function forgetSymbols(removed: string[]) {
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
  writeSetting('mode', mode);
  nextCloseQuery = 0;
 loadProfits(mode);
  saved = migrate(readSetting(mode, mode === 'demo' ? defaultDemo : structuredClone(empty)));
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
    feed.setSymbols(subscriptionTargets(saved));
    if (savedGrant && !authorizing) feed.start();
  }
  publish();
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
      setWindowLayout(window, input.layout, snapshot);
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
        const clientId = savedGrant?.clientId ?? readSetting<string | undefined>('clientId', undefined);
        const value = await authorizeFutu(clientId, (id) => writeSetting('clientId', id));
await storeCredentials(value);
 resetChartSession();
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
case 'position-prefs':
case 'position-privacy':
  updatePreferences(input, mode, saved);
  publish();
  return;
case 'position': {
  const update = updatePortfolio(input, mode, saved, quotes, profits);
  saved = update.profile;
  forgetSymbols(update.removed);
  recordProfit(update.recalculate);
  if (update.simulateSymbol) simulate(update.simulateSymbol);
  if (mode === 'live') feed.setSymbols(subscriptionTargets(saved));
  publish();
  return;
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
      requireStock(saved, symbol);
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
case 'kline-data': return queryKline(input, saved, mode, quotes, klines, session);
    case 'chart-prefs': {
      const nextPrefs = normalizeChartPrefs({ ...chartPrefs, ...input.patch });
      if (nextPrefs.period !== chartPrefs.period || nextPrefs.adjustment !== chartPrefs.adjustment) {
        klines.setViewing(null);
        chartTick = null;
      }
      chartPrefs = nextPrefs;
      writeSetting('chart-prefs', chartPrefs);
      publish();
      return;
    }
    case 'groups-view':
      groupsPageVisible = input.visible === true;
      return;
default: updateWatchlist(input, saved, () => forgetSymbols(pruneStocks(saved)), simulate);
 }
  saveProfile();
  // 更新首页自选、持仓的订阅集合。
  if (mode === 'live' && (['add', 'remove'] as string[]).includes(input.type)) {
    feed.setSymbols(subscriptionTargets(saved));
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

export function bootstrap() {
if (!app.requestSingleInstanceLock()) {
  if (development) console.log('[dev] 随笺已在运行。请先从托盘退出，再运行 npm run dev。');
  app.quit();
} else {
  app.setAppUserModelId(appId);
  if (process.platform === 'win32') app.setToastActivatorCLSID(toastClsid);
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; tray?.destroy(); recordProfit(); pushProbe.clear(); feed.stop(); });
  void app.whenReady().then(async () => {
openSettings();

    await restoreAuthorization();
    chartPrefs = normalizeChartPrefs(readSetting('chart-prefs', defaultChartPrefs));
    setMode(readSetting<Mode>('mode', 'demo'));
registerIpc(() => window, snapshot, command);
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
tray = createTray(iconPath,displayName,showWindow);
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

}
