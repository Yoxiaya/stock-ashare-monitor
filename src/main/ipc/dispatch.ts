import type { WindowController } from '@/main/window/controller';
import { pruneStocks } from '@/main/services/subscriptions';
import { BrowserWindow } from 'electron';
import type { Command } from '@/shared/domain';
import { updateWatchlist } from '@/main/ipc/watchlist';
import type { MarketState } from '@/main/state/market';
import type { MarketSession } from '@/main/services/market-session';
import type { ChartSession } from '@/main/services/chart-session';
import type { CommandResult } from '@/shared/contracts/desktop';
import { handleFunds } from './funds';
import { handleAuth } from './auth';
import { handleDetails } from './details';
import { handleWindow } from './window';
import type { createDataManager } from './data';
import { handlePortfolio } from './portfolio';
import type { UpdateManager } from '../updates/manager';

interface CommandContext {
  updates: UpdateManager;
  data: ReturnType<typeof createDataManager>;
  state: MarketState;
  market: MarketSession;
  charts: ChartSession;
  getWindow: () => BrowserWindow | undefined;
  windows: WindowController;
  visible: () => boolean;
  publish: () => void;
}
export function createDispatcher(context: CommandContext) {
  const { data, state, market, charts, getWindow, windows, visible, publish } = context;
  return async function dispatch(input: Command): Promise<CommandResult | void> {
    if (context.updates.view.phase === 'installing') return { error: '正在准备安装更新，请稍候。' };
    switch (input.type) {
      case 'update':
        return context.updates.handle(input);
      case 'data':
        return await data.handle(input, getWindow());
      case 'start-push-test':
      case 'clear-push-test':
      case 'quote-diagnostics':
      case 'authorize':
      case 'reconnect':
      case 'mode':
        return handleAuth(input, state, market, publish);
      case 'detail-target':
      case 'detail-refresh':
      case 'group-series':
      case 'detail-chart':
      case 'kline-data':
      case 'chart-period':
      case 'chart-prefs':
        return handleDetails(input, state, charts, visible, publish);
      case 'window-tools':
        return windows.handle(input);
      case 'exit-chart':
        return windows.switchLayout('exit-chart');
      case 'window-layout':
        return windows.switchLayout(input.layout);
      case 'close-window':
      case 'notification-shortcut':
        return handleWindow(input, getWindow());
      case 'funds':
        handleFunds(input, state);
        market.recordProfit();
        return publish();
      case 'position':
      case 'position-prefs':
      case 'position-privacy':
        handlePortfolio(input, state, market);
        return publish();
      case 'groups-view':
        state.groupsPageVisible = input.visible === true;
        return;
      default:
        return dispatchWatchlist(input, context);
    }
  };
}

function dispatchWatchlist(input: Command, { market, state, publish }: CommandContext) {
  const prune = () => market.forgetSymbols(pruneStocks(state.saved));
  updateWatchlist(input, state.saved, prune, market.simulate);
  market.saveProfile();
  if (input.type === 'add' || input.type === 'remove') market.syncSymbols();
  publish();
}
