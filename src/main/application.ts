import { WindowController } from './window/controller';
import { updatePreferences } from './ipc/portfolio';
import { BrowserWindow, powerMonitor } from 'electron';
import { chinaClock, type Mode, type ViewState } from '@/shared/domain';
import { readSetting } from '@/main/database/settings';
import { registerIpc } from '@/main/ipc/register';
import { MarketState } from './state/market';
import { createSnapshot, createPublisher } from './state/view';
import { createChartSession } from './services/chart-session';
import { createMarketSession, type MarketSession } from './services/market-session';
import { createDataManager } from './ipc/data';
import { createDispatcher } from './ipc/dispatch';
import { createUpdates } from './updates/desktop';

function togglePrivacy(state: MarketState, publish: () => void) {
  const { mode, saved } = state;
  updatePreferences({ type: 'position-privacy', mode, hidden: !saved.hidePositions }, mode, saved);
  publish();
}

function startMarketTasks(market: MarketSession, checkDaily: () => void, publish: () => void) {
  let checkedDay = chinaClock(Date.now()).date;
  const timer = setInterval(() => {
    const today = chinaClock(Date.now()).date;
    if (checkedDay !== today) {
      checkDaily();
      checkedDay = today;
      publish();
    }
    market.tick();
  }, 2000);
  powerMonitor.on('suspend', market.suspend);
  powerMonitor.on('resume', market.reconnect);
  return () => {
    clearInterval(timer);
    powerMonitor.off('suspend', market.suspend);
    powerMonitor.off('resume', market.reconnect);
  };
}

function windowVisible(window: BrowserWindow | undefined) {
  return !!window && !window.isDestroyed() && window.isVisible();
}

export function createApplication(getWindow: () => BrowserWindow | undefined) {
  const state = new MarketState();
  const visible = () => windowVisible(getWindow());
  const publisher = createPublisher(getWindow, snapshot);
  const { publish } = publisher;
  const charts = createChartSession(state, publish);
  const market = createMarketSession(state, charts, visible, publish);
  const windows = new WindowController({
    snapshot,
    publish,
    stopViewing: charts.stopViewing,
    privacy: () => togglePrivacy(state, publish),
  });
  function snapshot(): ViewState {
    return { ...createSnapshot(state, charts, market, windows.view), update: updates.view };
  }
  const data = createDataManager(state, market);
  const updates = createUpdates(publish, data.isBusy);
  data.checkDaily();
  const dispatch = createDispatcher({
    updates,
    data,
    state,
    market,
    charts,
    visible,
    publish,
    windows,
    getWindow,
  });
  market.setMode(readSetting<Mode>('mode', 'demo'));
  registerIpc(getWindow, snapshot, dispatch);
  updates.start();
  const stopTasks = startMarketTasks(market, data.checkDaily, publish);
  return {
    windows,
    updates,
    clearProbe: () => market.pushProbe.clear(),
    stop() {
      stopTasks();
      updates.stop();
      windows.stop();
      publisher.stop();
      market.suspend();
      charts.reset(false);
    },
  };
}
