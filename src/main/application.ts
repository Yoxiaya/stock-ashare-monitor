import { BrowserWindow, powerMonitor } from 'electron';
import type { Mode, ViewState } from '@/shared/domain';
import { readSetting } from '@/main/database/settings';
import { registerIpc } from '@/main/ipc/register';
import { MarketState } from './state/market';
import { createSnapshot, createPublisher } from './state/view';
import { createChartSession } from './services/chart-session';
import { createMarketSession } from './services/market-session';
import { createDispatcher } from './ipc/dispatch';

export function createApplication(getWindow: () => BrowserWindow | undefined) {
  const state = new MarketState();
  const visible = () => {
    const window = getWindow();
    return !!window && !window.isDestroyed() && window.isVisible();
  };
  const publisher = createPublisher(getWindow, snapshot);
  const { publish } = publisher;
  const charts = createChartSession(state, publish);
  const market = createMarketSession(state, charts, visible, publish);
  function snapshot(): ViewState {
    return createSnapshot(state, charts, market);
  }
  const dispatch = createDispatcher({ state, market, charts, visible, publish, snapshot, getWindow });
  market.setMode(readSetting<Mode>('mode', 'demo'));
  registerIpc(getWindow, snapshot, dispatch);
  const timer = setInterval(market.tick, 2000);
  powerMonitor.on('suspend', market.suspend);
  powerMonitor.on('resume', market.reconnect);
  return {
    clearProbe: () => market.pushProbe.clear(),
    stop() {
      clearInterval(timer);
      publisher.stop();
      powerMonitor.off('suspend', market.suspend);
      powerMonitor.off('resume', market.reconnect);
      market.suspend();
      charts.reset(false);
    },
  };
}
