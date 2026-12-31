import { createSnapshotScheduler } from '@/main/services/snapshots';
import type { QuoteProvider } from '@/main/providers/quote-provider';
import { FutuProvider } from '@/main/providers/futu/provider';
import { subscriptionTargets } from '@/main/services/subscriptions';
import type { Mode, Quote } from '@/shared/domain';
import { parseQuote } from '@/main/providers/futu/feed';
import { PushProbe } from '@/main/providers/futu/push-test';
import { empty, defaultDemo, migrate } from '@/main/database/profile';
import { readSetting, writeSetting } from '@/main/database/settings';
import { readUndo } from '@/main/database/undo';
import { archiveAssets } from './assets';
import { reportArchiveError, loadProfits, archiveProfit } from '@/main/services/profit';
import { savedGrant, authorizationMessage, getToken } from '@/main/services/auth';
import { quotePolling } from '@/main/services/market-client';
import { simulateQuotes } from '@/main/providers/mock-feed';
import type { MarketState } from '@/main/state/market';
import { createCalendar } from './calendar';
import { applyQuote } from './quotes';
import type { ChartSession } from './chart-session';

interface SessionContext {
  state: MarketState;
  charts: ChartSession;
  visible: () => boolean;
  publish: () => void;
}
function createStorage(state: MarketState) {
  function saveProfile() {
    writeSetting(state.mode, state.saved);
  }

  function recordProfit(changed = false, force = false) {
    try {
      archiveAssets(state, changed || force);
    } catch {
      reportArchiveError();
    }
    archiveProfit(state.saved, state.mode, state.quotes, state.sessionDate, state.tradingDay, changed);
  }

  return { saveProfile, recordProfit };
}
function createQuoteStream({ state, charts, publish }: SessionContext) {
  function acceptQuote(quote: Quote, push: boolean) {
    if (!applyQuote(state, quote, push)) return;
    charts.applyTick(quote);
    publish();
  }
  function simulate(onlySymbol?: string) {
    if (state.mode === 'demo') simulateQuotes(state.saved.stocks, state.quotes, acceptQuote, onlySymbol);
  }

  return { acceptQuote, simulate };
}
type Sources = ReturnType<typeof createSources>;
function createSources(context: SessionContext, saveProfile: () => void) {
  const { state, publish } = context;
  const { acceptQuote, simulate } = createQuoteStream(context);
  const pushProbe = new PushProbe({ token: getToken, changed: publish, now: Date.now });

  const feed: QuoteProvider = new FutuProvider({
    token: getToken,
    status: value => {
      state.connection = value;
      if (value.phase === 'connected') void calendar.loadCalendar();
      publish();
    },
    quote: frame => {
      if (state.mode !== 'live' || typeof frame.symbol !== 'string') return;
      const quote = parseQuote(frame, Date.now(), state.quotes[frame.symbol]);
      if (quote) acceptQuote(quote, true);
    },
    subscriptions: value => {
      state.subscriptions = value;
      quotePolling.sync(value);
      void scheduler.refreshDeniedQuotes();
      publish();
    },
    subscribed: symbols => {
      void scheduler.backfill(symbols);
    },
  });

  const calendar = createCalendar(state, feed, publish);
  const scheduler = createScheduler(context, feed, acceptQuote, saveProfile);
  return { calendar, scheduler, feed, pushProbe, simulate };
}
function createScheduler(
  { state, visible, publish }: SessionContext,
  feed: QuoteProvider,
  acceptQuote: (quote: Quote, push: boolean) => void,
  saveProfile: () => void,
) {
  return createSnapshotScheduler(
    feed,
    () => ({
      saved: state.saved,
      mode: state.mode,
      connection: state.connection,
      subscriptions: state.subscriptions,
      quotes: state.quotes,
      groupsPageVisible: state.groupsPageVisible,
      sessionDate: state.sessionDate,
      tradingDay: state.tradingDay,
      visible: visible(),
      active: state.session().active,
    }),
    acceptQuote,
    () => {
      saveProfile();
      publish();
    },
  );
}
type Archive = ReturnType<typeof createStorage>['recordProfit'];
function createModeSwitch(
  { state, charts, publish }: SessionContext,
  { feed, pushProbe, calendar, scheduler, simulate }: Sources,
  recordProfit: Archive,
) {
  return function setMode(next: Mode, source: 'switch' | 'restore' = 'switch') {
    // 恢复后数据库已有新的日历，不能用旧内存持仓再次归档。
    if (source === 'switch') recordProfit(false, true);
    pushProbe.clear();
    feed.stop();
    calendar.reset();
    scheduler.reset();
    if (source === 'switch') writeSetting('mode', next);
    loadProfits(next);
    const initial = next === 'demo' ? defaultDemo : empty;
    state.reset(next, migrate(readSetting(next, structuredClone(initial))));
    state.undo = readUndo(next, state.saved.positions);
    charts.reset(false);
    if (state.mode === 'demo') {
      state.connection = { phase: 'demo', message: '正在播放模拟行情' };
      for (let index = 0; index < 26; index++) simulate();
    } else {
      state.connection = authorizationMessage
        ? { phase: 'error', message: authorizationMessage }
        : { phase: 'idle', message: '尚未连接富途' };
      feed.setSymbols(subscriptionTargets(state.saved));
      if (savedGrant && !state.authorizing) feed.start();
    }
    publish();
  };
}
function createLifecycle(
  { state, charts, visible, publish }: SessionContext,
  { feed, pushProbe, calendar, scheduler, simulate }: Sources,
  recordProfit: Archive,
) {
  function tick() {
    if (state.mode === 'demo') simulate();
    else {
      void scheduler.refreshClosingQuotes();
      void calendar.loadCalendar();
      void scheduler.refreshDeniedQuotes();
      void scheduler.refreshGroupQuotes();
      // 隐藏到托盘时 visible 为假，详情与图表数据暂停轮询；恢复显示后按缓存时间补刷。
      const context = { visible: visible(), trading: state.session().active };
      charts.detailService.tick(context);
      charts.klines.tick(context);
      publish();
    }
    recordProfit();
  }
  function syncSymbols() {
    if (state.mode === 'live') feed.setSymbols(subscriptionTargets(state.saved));
  }
  function reconnect() {
    if (state.mode === 'live' && savedGrant && !state.authorizing) feed.start();
  }
  function suspend() {
    recordProfit(false, true);
    pushProbe.clear();
    if (state.mode === 'live') feed.stop();
  }
  function resetAuthorization() {
    calendar.reset();
    scheduler.reset();
    charts.reset();
  }
  return { tick, syncSymbols, reconnect, suspend, resetAuthorization };
}
export function createMarketSession(
  state: MarketState,
  charts: ChartSession,
  visible: () => boolean,
  publish: () => void,
) {
  const context = { state, charts, visible, publish };
  const { saveProfile, recordProfit } = createStorage(state);
  const sources = createSources(context, saveProfile);
  const { scheduler, feed, pushProbe, simulate } = sources;
  function forgetSymbols(removed: string[]) {
    for (const symbol of removed) {
      delete state.quotes[symbol];
      delete state.series[symbol];
      scheduler.forget(symbol);

      charts.forget(symbol);
    }
  }
  return {
    feed,
    pushProbe,
    saveProfile,
    recordProfit,
    simulate,
    forgetSymbols,
    setMode: createModeSwitch(context, sources, recordProfit),
    ...createLifecycle(context, sources, recordProfit),
  };
}
export type MarketSession = ReturnType<typeof createMarketSession>;
