import { BrowserWindow } from 'electron';
import type { ViewState } from '@/shared/domain';
import { demoDetailView } from '@/main/providers/futu/detail';
import { profits, profitError } from '@/main/services/profit';
import { savedGrant, authorizationMessage } from '@/main/services/auth';
import { layout } from '@/main/window/layout';
import type { MarketState } from '@/main/state/market';
import type { ChartSession } from '@/main/services/chart-session';
import type { MarketSession } from '@/main/services/market-session';

export function createSnapshot(
  state: MarketState,
  charts: ChartSession,
  market: MarketSession,
  windowTools: ViewState['windowTools'],
): ViewState {
  const { mode, saved, connection, quotes, subscriptions, series } = state;
  const { detailService, chartPrefs, chartTick, chartRevision } = charts;
  const { pushProbe } = market;
  const session = state.session();
  const detailSymbol = detailService.symbol;
  return {
    layout,
    windowTools,
    undo: state.undo,
    backupWarning: state.backupWarning,
    mode,
    authorized: !!savedGrant,
    authorizationMessage,
    connection,
    session: session.label,
    activeSession: session.active,
    funds: saved.funds,
    positions: saved.positions,
    positionPrefs: saved.positionPrefs,
    hidePositions: saved.hidePositions,
    stocks: saved.stocks,
    groups: saved.groups,
    sorts: saved.sorts,
    profits,
    profitError,
    quotes,
    subscriptions,
    series,
    detail: detailSymbol
      ? mode === 'demo'
        ? demoDetailView(detailSymbol, detailService.currentTab, quotes[detailSymbol])
        : detailService.view()
      : null,
    chartPrefs,
    symbolPeriods: charts.symbolPeriods,
    chartTick,
    chartRevision,
    pushTest: pushProbe.result,
  };
}

export function createPublisher(getWindow: () => BrowserWindow | undefined, snapshot: () => ViewState) {
  let stopped = false;
  let publishTimer: ReturnType<typeof setTimeout> | undefined;
  function publish() {
    if (stopped || publishTimer) return;
    publishTimer = setTimeout(() => {
      publishTimer = undefined;
      const window = getWindow();
      if (window && !window.isDestroyed()) window.webContents.send('monitor:update', snapshot());
    }, 120);
  }

  return {
    publish,
    stop() {
      stopped = true;
      clearTimeout(publishTimer);
    },
  };
}
