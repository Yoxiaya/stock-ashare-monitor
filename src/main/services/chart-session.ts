import { chinaClock } from '@/shared/domain';
import type { ChartTick, Quote } from '@/shared/domain';
import { FormingTracker, isChartPeriod, type ChartPeriod } from '@/shared/kline';
import { defaultChartPrefs, normalizeChartPrefs } from '@/shared/chart-prefs';
import type { ChartPrefs } from '@/shared/chart-prefs';
import { GroupHistory } from './group-history';
import { DetailService } from '@/main/providers/futu/detail';
import { KlineService } from '@/main/providers/futu/kline';
import { readSetting, writeSetting } from '@/main/database/settings';
import { detailRequest } from '@/main/services/market-client';
import type { MarketState } from '@/main/state/market';

function loadPeriods(mode: MarketState['mode']): Record<string, ChartPeriod> {
  const saved = readSetting<unknown>('chart-periods-' + mode, {});
  if (!saved || typeof saved !== 'object') return {};
  return Object.fromEntries(
    Object.entries(saved).filter(
      (entry): entry is [string, ChartPeriod] => /^(SH|SZ)\.\d{6}$/.test(entry[0]) && isChartPeriod(entry[1]),
    ),
  );
}

export function createChartSession(state: MarketState, publish: () => void) {
  let symbolPeriods = loadPeriods(state.mode);
  let chartPrefs: ChartPrefs = normalizeChartPrefs(readSetting('chart-prefs', defaultChartPrefs));
  let chartTick: ChartTick | null = null;
  let chartTickSeq = 0;
  let chartRevision = 0;
  const groupHistory = new GroupHistory(state, detailRequest);
  const detailService = new DetailService({
    request: detailRequest,
    now: Date.now,
    today: () => chinaClock(Date.now()).date,
    todayClosed: () =>
      state.mode === 'live' && state.tradingDay === true && state.session().label === '已收盘',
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
    todayClosed: () =>
      state.mode === 'live' && state.tradingDay === true && state.session().label === '已收盘',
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
        chartTick = {
          symbol,
          period: viewing.period,
          adjustment: viewing.adjustment,
          forming: bar,
          seq: ++chartTickSeq,
        };
        publish();
      }
    },
  });
  function applyTick(quote: Quote) {
    // 形成中 K 线只随真实有效报价推进；快照报价仅更新累计量基准，不产生增量。
    const viewing = klines.viewingQuery;
    if (viewing && quote.symbol === viewing.symbol) {
      const tracker = trackerFor(quote.symbol);
      tracker.apply(quote);
      if (!quote.snapshot) {
        const bar = tracker.update(viewing.period, quote);
        if (bar)
          chartTick = {
            symbol: quote.symbol,
            period: viewing.period,
            adjustment: viewing.adjustment,
            forming: bar,
            seq: ++chartTickSeq,
          };
      }
    }
  }
  function reset(reload = true) {
    // 详情与K线缓存按授权会话隔离，重新授权后旧缓存全部作废。
    symbolPeriods = loadPeriods(state.mode);
    groupHistory.reset();
    detailService.reset();
    klines.reset();
    formingBySymbol.clear();
    chartTick = null;
    if (reload) chartRevision++;
  }

  function stopViewing() {
    klines.setViewing(null);
    chartTick = null;
  }
  function setSymbolPeriod(symbol: string, period: ChartPeriod) {
    const next = { ...symbolPeriods, [symbol]: period };
    writeSetting('chart-periods-' + state.mode, next);
    symbolPeriods = next;
    if (klines.viewingQuery?.symbol === symbol && klines.viewingQuery.period !== period) stopViewing();
  }
  function setPreferences(patch: Record<string, unknown>, compact: boolean) {
    const nextPrefs = normalizeChartPrefs({ ...chartPrefs, ...patch });
    writeSetting('chart-prefs', nextPrefs);
    const viewing = klines.viewingQuery;
    if (
      (nextPrefs.period !== chartPrefs.period && viewing && (compact || !symbolPeriods[viewing.symbol])) ||
      nextPrefs.adjustment !== chartPrefs.adjustment
    ) {
      stopViewing();
    }
    chartPrefs = nextPrefs;
  }
  function forget(symbol: string) {
    formingBySymbol.delete(symbol);
    detailService.forget(symbol);
    groupHistory.forget(symbol);
  }
  return {
    detailService,
    groupHistory,
    klines,
    applyTick,
    reset,
    stopViewing,
    setPreferences,
    setSymbolPeriod,
    get symbolPeriods() {
      return symbolPeriods;
    },
    forget,
    get chartPrefs() {
      return chartPrefs;
    },
    get chartTick() {
      return chartTick;
    },
    get chartRevision() {
      return chartRevision;
    },
  };
}
export type ChartSession = ReturnType<typeof createChartSession>;
